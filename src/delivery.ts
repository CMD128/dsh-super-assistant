import { fingerprint } from './briefing.ts'
import type { GoalService, GoalView } from '@deepseek-ai/dsh-goal'
import type { GoalRequest, GoalTracking } from './goals.ts'
import { stat } from 'node:fs/promises'
import { imageBlocks, requireVision, type ImageRef } from './images.ts'
import { appendPluginRecord } from '@deepseek-ai/dsh-session-store'
import { observe } from './observation.ts'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionEventMap, SessionEvent } from '@deepseek-ai/dsh-session/types'
import type { SessionId } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-subagent'

declare module '@deepseek-ai/dsh-session/types' {
  interface PluginRecordMap {
    'plugin:gw-assistant/result': { taskId: string; receipt: number }
  }
}

// DSH can inject a change notice before the scheduled delivery in the same turn.
export function isTurnInput(data: {
  source?: { kind: string }
  content?: ReturnType<typeof createUserMessage>['content']
}) {
  const kind = data.source?.kind
  if (kind !== 'schedule') return kind === 'user' || kind === 'agent-message'
  const parts = data.content
  return !(parts?.length === 1 && parts[0].type === 'text' && parts[0].text.startsWith('[SCHEDULE CHANGE]\n'))
}

type Result = {
  status: 'delivered' | 'running' | 'blocked' | 'failed' | 'cancelled' | 'review' | 'partial' | 'completed'
  detail: string
  waiting?: true
  missingEvidence?: true
  progress?: string
  answered?: true
  ended?: true
}
function waitingFor(pending: readonly string[]) {
  return {
    status: 'blocked' as const,
    waiting: true as const,
    detail: '目标会话正在等待用户' + (pending.includes('approval') ? '审批' : '输入'),
  }
}

function hostErrorCode(error?: { code?: string; message?: string }) {
  // DSH rc.4 can wrap the working directory failure as UNKNOWN.
  if (error?.message?.includes('working-directory: directory does not exist:'))
    return 'WORKING_DIRECTORY_UNAVAILABLE'
  return error?.code
}

function failureReason(code?: string) {
  switch (code) {
    case 'QUOTA':
    case 'ACCOUNT_QUOTA':
      return '模型额度不足，请检查可用额度。'
    case 'AUTH':
      return '模型认证或权限不足，请检查账号和模型权限。'
    case 'WORKING_DIRECTORY_UNAVAILABLE':
      return '工作目录不可用，请核对执行环境。'
    case 'RATE_LIMIT':
      return '模型服务限流，请稍后核对。'
  }
}

// The native driver can already have started the next round by the time the host
// observes turn/end. Ignore that round only while it has produced no work.
function stalledRounds(events: SessionEvent[], goal: GoalView) {
  let end = events.length
  let round = goal.roundsStarted
  let prior = ''
  let repeats = 0
  for (let i = end - 1; i >= 0; i--) {
    if (events[i].type !== 'turn/start') continue
    const turn = events.slice(i + 1, end)
    end = i
    const inputs = turn.filter(
      (e) =>
        e.type === 'user/message' &&
        (isTurnInput(e.data) || (e.data.source.kind === 'goal' && e.data.source.round > 0)),
    )
    const input = inputs[0]
    if (inputs.length !== 1 || input.type !== 'user/message') return
    const source = input.data.source
    if (
      source.kind !== 'goal' ||
      source.goalId !== goal.id ||
      source.revision !== goal.revision ||
      source.round !== round
    )
      return
    const ends = turn.filter((e) => e.type === 'turn/end')
    const answers = turn.filter((e) => e.type === 'assistant/message')
    const tools = turn.some((e) => e.type === 'tool/call' || e.type === 'tool/result')
    if (!ends.length && round === goal.roundsStarted && !tools && !answers.length) {
      round--
      continue
    }
    if (ends.length !== 1) return
    const reason = ends[0].data.reason
    if (reason.kind === 'error' && !repeats) return failureReason(hostErrorCode(reason.error))
    if (reason.kind !== 'completed' || tools || answers.length !== 1 || answers[0].data.interrupted) return
    const text = answers[0].data.message.content
      .filter((p) => p.type === 'text')
      .map((p) => p.text)
      .join('')
      .trim()
    if (
      !/^(?:暂无进展|没有新进展|无新进展|无法继续|仍在等待|等待用户|缺少输入|权限不足|额度不足|no progress\b|waiting for (?:user )?input\b)/i.test(
        text,
      ) ||
      (prior && prior !== text)
    )
      return
    prior = text
    if (++repeats === 3) return '连续 3 轮受阻，无新进展。'
    round--
  }
}

type Reference = { sessionId: string; messageId: string }
type Request = {
  callerId: string
  workspaceId: string
  sessionId: string
  title: string
  message: string
  afterMessageId?: string
  images?: ImageRef[]
  onDispatch?: () => void
  beforeSend?: (ref: Reference) => Promise<void>
}
type Workspace = { id: string; path: string; title: string; sessionIds: readonly string[] }
type Summary = {
  sessionId: string
  updatedAt?: number
  origin?: string
  running: boolean
  projections?: { values: { title?: string | null; agentPreset?: string | null } }
}

// Completion means the target reported verifiable evidence, not that its tests were independently rerun.
function boundedAnswer(reply: string) {
  return reply.length <= 6000
    ? reply
    : reply.slice(0, 4500) + '\n…中间部分已省略，完整结果请查看原会话…\n' + reply.slice(-1500)
}
function reportedResult(reply: string, request: string): Result {
  const answer = boundedAnswer(reply)
  if (/^(?:[>*#▸\s]*)(?:结论[：:]\s*)?部分完成/.test(reply)) return { status: 'partial', detail: answer }
  if (/^(?:我会|我将|我打算|计划先|接下来我会)/.test(reply))
    return { status: 'review', detail: '执行方描述了计划，请核对是否已交付。\n' + answer }
  const text = reply.replace(/[*`]/g, '')
  const verdict = text
    .replace(/(?:未完成项[：:][ \t]*无|没有未完成项)(?=[。；;，,！!\n]|$)/gu, '')
    .replace(/\b0\s*项?\s*(?:failed|errors?|failures?|失败|错误)/gi, '')
  const negative =
    /失败|未通过|没通过|未完成|未执行|未运行|待确认|暂无|未验证|缺失|待验证|未能|无法|\b(?:failed|failures?|errors?|not|pending|blocked)\b/i
  const tests =
    /\b[1-9]\d*\s*(?:tests?\s+passed|passed)\b|[1-9]\d*\s*(?:项|个)?\s*测试通过|\b([1-9]\d*)\s*\/\s*\1\s*通过/i
  const partial = [...text.matchAll(/(\d+)\s*\/\s*(\d+)\s*[项个]?\s*(?:测试)?通过/g)].some(
    ([, passed, total]) => passed !== total,
  )
  const artifact = /^\s*(?:证据|依据)\s*[:：].*(?:https?:\/\/\S+|[\w\-\u4e00-\u9fff]+\.[a-z]\w*\b)/im
  if (!partial && !negative.test(verdict) && (tests.test(text) || artifact.test(text))) {
    return { status: 'completed', detail: answer }
  }
  if (reply && /[只仅]需?回复|用.{1,6}句话回复/.test(request))
    return { status: 'review', detail: '已收到文字回复，请核对内容。\n' + answer }
  const missing =
    !negative.test(verdict) &&
    !partial &&
    /(?:已经?完成|已交付|已验证|测试通过|验证通过|全部通过|已执行完)/.test(text) &&
    !/[?？]|等待|请求|需要你|阻塞|报错|故障|额度|余额不足|配额耗尽|限流|工作目录不可用|没有新进展|无新进展|权限|重复|无法|暂停|未提供|没有依据|no progress|quota exceeded|permission denied/i.test(
      text,
    )
  return {
    status: 'review',
    detail: '请核对结果依据。' + answer,
    ...(missing ? { missingEvidence: true as const } : {}),
  }
}

export async function directoryState(path: string) {
  try {
    return (await stat(path)).isDirectory() ? 'available' : 'not_directory'
  } catch (error) {
    switch ((error as NodeJS.ErrnoException).code) {
      case 'ENOENT':
        return 'missing'
      case 'ENOTDIR':
        return 'not_directory'
      case 'EACCES':
      case 'EPERM':
      case 'ELOOP':
        return 'inaccessible'
      default:
        throw error
    }
  }
}

async function requireDirectory(path: string, original?: string) {
  const status = await directoryState(path)
  if (status === 'available') return
  // DSH can restore the original directory if a temporary checkout disappeared.
  if (
    status === 'missing' &&
    original &&
    original !== path &&
    (await directoryState(original)) === 'available'
  )
    return
  const reason = { missing: '不存在', not_directory: '已被文件占用', inaccessible: '不可访问' }[status]
  throw Error('目标工作目录' + reason + '，未发送。请核对目录，勿自动改路径或创建链接。')
}

export class Delivery {
  private readonly ctx: any
  constructor(ctx: any) {
    this.ctx = ctx
  }

  workspaceExists(workspaceId: string): boolean {
    return !!this.ctx.workspaceRegistry.get(workspaceId)
  }
  workspacePath(workspaceId: string): string {
    const path = this.ctx.workspaceRegistry.get(workspaceId)?.path
    if (!path) throw Error('工作区目录不可用')
    return path
  }
  workspaceOf(path: string): string | undefined {
    const matches = this.ctx.workspaceRegistry.list().filter((w: Workspace) => w.path === path)
    return matches.length === 1 ? matches[0].id : undefined
  }

  scheduler(): Pick<import('@deepseek-ai/dsh-schedule').ScheduleService, 'catalog' | 'create' | 'edit'> {
    const service = this.ctx.get('schedule')
    if (!service) throw Error('DSH 未启用自动化任务服务')
    return service
  }

  contains(workspaceId: string, sessionId: string, archived = false): boolean {
    const registry = this.ctx.workspaceRegistry
    return (
      !!registry.get(workspaceId)?.sessionIds.includes(sessionId) &&
      registry.archivedSessionIds.includes(sessionId) === archived
    )
  }

  async presets(): Promise<{ id: string; name?: string }[]> {
    const rows: { id: string; name?: string; broken?: unknown }[] = await this.ctx.agentPresets.list()
    return rows.filter((p) => !p.broken && p.id !== 'gw-assistant').map(({ id, name }) => ({ id, name }))
  }

  async register(path: string, name: string): Promise<string> {
    const registry = this.ctx.workspaceRegistry
    const known: Workspace[] = registry.list()
    if (known.some((w) => w.title === name || w.path === path)) throw Error('工作区已存在')
    const workspace = await registry.create(path, name)
    if (workspace.path !== path || workspace.title !== name || workspace.sessionIds.length)
      throw Error('工作区状态已变化，未授予权限')
    return workspace.id
  }

  async createSession(workspaceId: string, agentPreset: string | undefined, title: string): Promise<string> {
    await requireDirectory(this.workspacePath(workspaceId))
    const session = await this.ctx.sessionController.create({ workspaceId, agentPreset })
    if (
      !this.contains(workspaceId, session.sessionId) ||
      (agentPreset && session.agentPreset !== agentPreset)
    )
      throw Error('新会话的工作区或预设与请求不符')
    // DSH only derives titles from human prompts. A relay never triggers that path.
    try {
      await this.ctx.sessionController.rename({ sessionId: session.sessionId, title })
    } catch (cause) {
      throw Error(`会话 ${session.sessionId} 已创建，命名失败，消息未发送。请核对已有会话。`, { cause })
    }
    return session.sessionId
  }

  async list(includeArchived = false) {
    const registry = this.ctx.workspaceRegistry
    const { items }: { items: Summary[] } = await this.ctx.sessionController.list(
      {},
      new AbortController().signal,
    )
    const workspaces: Workspace[] = registry.list()
    const archived = new Set(registry.archivedSessionIds)
    const owners = new Map<string, string>()
    for (const workspace of workspaces) {
      for (const id of workspace.sessionIds) owners.set(id, workspace.id)
    }
    return {
      workspaces: workspaces.map(({ id, title }) => ({ id, name: title })),
      sessions: items.flatMap(({ sessionId: id, updatedAt, origin, running, projections }) => {
        const workspaceId = owners.get(id)
        if (!workspaceId || (!includeArchived && archived.has(id)) || origin === 'subagent') return []
        return [
          {
            id,
            workspaceId,
            ...(includeArchived ? { archived: archived.has(id) } : {}),
            ...(updatedAt ? { updatedAt } : {}),
            title: projections?.values.title ?? '未命名会话',
            busy: running,
            assistant: projections?.values.agentPreset === 'gw-assistant',
          },
        ]
      }),
    }
  }

  private inserts = new WeakMap<object, Set<string>>()
  private stopping = new WeakMap<object, number>()
  async goalStall(sessionId: string, tracked: GoalTracking, activation: GoalView['activation'] = 'armed') {
    const agent = this.ctx.agents.get(sessionId)
    if (!agent) return
    const goals: GoalService = this.ctx.get('goals')
    const goal = goals.get(agent)
    if (
      !goal ||
      goal.id !== tracked.id ||
      goal.revision !== tracked.revision ||
      goal.phase !== 'active' ||
      goal.activation !== activation ||
      !goal.roundsStarted
    )
      return
    const cursor = agent.session.seq
    const events = await agent.session.readEvents(Math.max(0, cursor - 256), cursor)
    const reason = stalledRounds(events, goal)
    if (reason) return { cursor, reason }
  }

  async goalWait(sessionId: string, goal: GoalView) {
    if (this.ctx.agents.get(sessionId)?.status !== 'running') return
    const state = await this.ctx.sessionController.state({ sessionId }, new AbortController().signal)
    if (!state.pendingInput.length) return
    const running = await this.openTurn(sessionId, true)
    if (!running || running.session.seq !== running.end || running.inputs.length !== 1) return
    const source = running.inputs[0].data.source
    if (
      source.kind === 'goal' &&
      source.goalId === goal.id &&
      source.revision === goal.revision &&
      source.round === goal.roundsStarted
    )
      return waitingFor(state.pendingInput)
  }

  async goal(
    request:
      | (GoalRequest & { maxGoalRounds?: number })
      | { action: 'disarm'; sessionId: string; objective?: never },
    verify: () => void,
    expected?: { id: string; revision: number; activation: GoalView['activation']; cursor?: number } | null,
    expiration = false,
  ): Promise<GoalView | null> {
    const { sessionId, action, objective } = request
    const goals: GoalService = this.ctx.get('goals')
    if (!goals) throw Error('DSH 未启用原生目标服务')
    const found = await this.ctx.sessionController.resolveAgent(sessionId)
    if ('error' in found) throw found.error
    const { agent } = found
    const { session } = agent
    if (
      session.header.origin === 'subagent' ||
      this.ctx.agentPresets.presetForSession(session) === 'gw-assistant'
    )
      throw Error('仅允许普通会话的原生目标')
    if (action === 'create' || action === 'resume') {
      const wd = this.ctx.workingDirectory
      if (!wd.host(session))
        await requireDirectory(wd.get(session), session.header.cwd ?? wd.defaultDirectory)
    }
    // Host pause aborts the whole live turn. Never cancel a competing user prompt.
    const running =
      agent.status === 'running' && action === 'pause' ? await this.openTurn(sessionId, true) : undefined
    verify()
    const current = goals.get(agent) ?? null
    if (action === 'get') return current
    if (
      expected === undefined ||
      current?.id !== expected?.id ||
      current?.revision !== expected?.revision ||
      current?.activation !== expected?.activation
    ) {
      if (expiration) return null
      throw Error('目标已变化，请重新查询')
    }
    if (expected?.cursor !== undefined && expected.cursor !== session.seq) return null
    if (action === 'disarm') return goals.disarm(agent) ?? null
    const competing =
      agent.inbox.nextStep.length ||
      agent.inbox.nextTurn.length ||
      (agent.status !== 'idle' &&
        (!running ||
          running.agent !== agent ||
          running.end !== session.seq ||
          !running.inputs.every(
            ({ data }: any) =>
              data.source.kind === 'goal' &&
              data.source.goalId === current?.id &&
              data.source.revision === current?.revision &&
              data.source.round > 0,
          )))
    if (competing) {
      if (expected?.cursor !== undefined) return null
      if (expiration && action === 'pause') return goals.disarm(agent) ?? null
      throw Error('无法确认当前轮只属于此目标，未中断或修改')
    }
    if (action === 'create')
      return goals.create(agent, { objective: objective!, maxGoalRounds: request.maxGoalRounds })
    if (!current) throw Error('会话没有当前目标')
    const ref = { id: current.id, revision: current.revision }
    if (action === 'edit') return goals.edit(agent, ref, { objective: objective! })
    return goals[action](agent, ref)
  }

  private async openTurn(sessionId: string, goalTurn = false) {
    const agent = this.ctx.agents.get(sessionId)
    if (
      agent?.status !== 'running' ||
      this.ctx.agentPresets.presetForSession(agent.session) === 'gw-assistant'
    )
      return
    const { session } = agent
    const end = session.seq
    let cursor = end
    let events: any[] = []
    while (cursor > 0) {
      const from = Math.max(0, cursor - 128)
      const page = await session.readEvents(from, cursor)
      const i = page.findLastIndex((e: any) => e.type === 'turn/start' || e.type === 'turn/end')
      if (i >= 0) {
        if (page[i].type === 'turn/end') return
        events = page.slice(i).concat(events)
        const inputs = events.filter(
          (e) =>
            e.type === 'user/message' &&
            (isTurnInput(e.data) || (goalTurn && e.data.source.kind === 'goal' && e.data.source.round > 0)),
        )
        if (!inputs.length) return
        const ref = { sessionId, start: page[i].seq as number, inputId: inputs.at(-1).data.id as string }
        return { ref, agent, session, end, events, inputs }
      }
      events = page.concat(events)
      cursor = from
    }
  }
  async live(sessionId: string, messageId?: string) {
    const row = await this.openTurn(sessionId)
    if (
      !row ||
      (messageId &&
        (row.inputs[0].data.id !== messageId ||
          row.inputs.slice(1).some((e) => !this.inserts.get(row.session)?.has(e.data.id))))
    )
      return
    return {
      ...observe(row.events),
      ref: row.ref,
      stopping: this.stopping.get(row.session) === row.ref.start,
    }
  }
  async control(
    ref: { sessionId: string; start: number; inputId: string },
    action: 'stop' | 'report' | 'append',
    allowed: () => boolean,
    callerId?: string,
    body?: string,
    repeat?: number,
    images?: ImageRef[],
  ) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const row = await this.openTurn(ref.sessionId)
      if (!row || row.ref.start !== ref.start || row.ref.inputId !== ref.inputId)
        throw Error('执行轮次已变化或已结束，请刷新')
      if (action === 'append' && images?.length) await requireVision(this.ctx.llm, row.agent)
      if (!allowed()) throw Error('管理权限已变化')
      if (
        this.ctx.agents.get(ref.sessionId) !== row.agent ||
        row.agent.status !== 'running' ||
        row.session.seq !== row.end
      )
        continue
      if (this.stopping.get(row.session) === ref.start) throw Error('已请求停止，请等待该轮结束')
      if (repeat !== undefined) {
        const sample = observe(row.events)
        if (
          !sample.threshold ||
          sample.repeatStart !== repeat ||
          row.inputs.length !== 1 ||
          row.agent.inbox.nextStep.length ||
          row.agent.inbox.nextTurn.length
        )
          throw Error('重复状态已变化，未自动停止')
      }
      if (action !== 'stop') {
        if (!callerId) throw Error('请先绑定主会话')
        if (row.agent.inbox.nextStep.length || row.agent.inbox.nextTurn.length)
          throw Error('已有排队内容，请先核对')
        const text = action === 'report' ? '请先用一句话汇报已有结果和阻塞点。不要重复已经完成的操作。' : body
        if (!text) throw Error('请提供补充内容')
        const input = createUserMessage({
          content: [
            { type: 'text', text: 'Session ' + callerId + ' sent a message: ' },
            { type: 'text', text },
            ...imageBlocks(action === 'append' ? images : undefined),
          ],
          source: { kind: 'agent-message', form: 'relay', senderSessionId: callerId as SessionId },
        })
        row.agent.steer(input)
        const ids = this.inserts.get(row.session) ?? new Set<string>()
        ids.add(input.id)
        this.inserts.set(row.session, ids)
        return {
          state: 'queued',
          messageId: input.id,
          notice: '已加入下一步，等待执行者读取。不会打断当前工具。',
        }
      }
      this.ctx.sessionController.cancel({ sessionId: ref.sessionId })
      this.stopping.set(row.session, ref.start)
      if (callerId && repeat === undefined && !row.agent.inbox.nextTurn.length) {
        const stopped = await this.confirmStop(ref, 800)
        if (stopped?.() && allowed())
          return { state: 'stopped', notice: '已核实该会话本轮已中断。后续计划不受影响。' }
      }
      return { state: 'requested', notice: '已请求停止本轮，等待中断回执。原有排队消息保留。' }
    }
    throw Error('运行状态已变化，请重新查询')
  }

  async afterStop(ref: { sessionId: string; start: number; inputId: string }) {
    const valid = await this.confirmStop(ref, 5000)
    if (!valid) throw Error('停止结果未确认或目标已变化，未发送新要求')
    return valid
  }

  private async confirmStop(ref: { sessionId: string; start: number; inputId: string }, timeout: number) {
    const agent = this.ctx.agents.get(ref.sessionId)
    if (!agent) return
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const idle = await Promise.race([
        agent.whenIdle().then(() => true),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(false), timeout)
        }),
      ])
      if (!idle) return
    } finally {
      clearTimeout(timer)
    }
    const end = agent.session.seq
    const events: any[] = await agent.session.readEvents(ref.start, end)
    const last = events.findLast((e) => e.type === 'turn/start' || e.type === 'turn/end')
    const input = events.findLast((e) => e.type === 'user/message' && isTurnInput(e.data))
    const valid = () =>
      this.ctx.agents.get(ref.sessionId) === agent &&
      agent.status === 'idle' &&
      agent.session.seq === end &&
      !agent.inbox.nextStep.length &&
      !agent.inbox.nextTurn.length
    if (
      !valid() ||
      events.filter((e) => e.type === 'turn/start').length !== 1 ||
      last?.type !== 'turn/end' ||
      last.data.reason.kind !== 'aborted' ||
      input?.data.id !== ref.inputId
    )
      return
    return valid
  }

  // The log carries a pointer only. This is never an inbox message or a new model turn.
  async postResult(callerId: string, taskId: string, receipt: number, allowed: () => boolean) {
    const registry = this.ctx.workspaceRegistry
    const present = () => registry.list().some((w: Workspace) => this.contains(w.id, callerId))
    if (!present() || !allowed()) return
    const found = await this.ctx.sessionController.resolveAgent(callerId)
    if ('error' in found) throw found.error
    const { session } = found.agent
    if (!present() || this.ctx.agentPresets.presetForSession(session) !== 'gw-assistant' || !allowed()) return
    appendPluginRecord(session, 'plugin:gw-assistant/result', { taskId, receipt })
    if (!(await this.ctx.sessions.flush(session))) throw Error('交办结果未确认写入发起会话')
  }

  // Correlate the last visible text and end of the exact native turn, including after a restart.
  async reportOutcome(caller: string, wake: { id: string; after: number }) {
    const found = await this.ctx.sessionController.resolveAgent(caller)
    if ('error' in found) throw found.error
    const agent = found.agent
    const events: any[] = await agent.session.readEvents(wake.after, agent.session.seq)
    let received = false,
      answered = false
    for (const { type, data } of events) {
      if (type === 'user/message' && data.id === wake.id) received = true
      if (!received) continue
      if (type === 'assistant/message' && !data.interrupted)
        answered = data.message.content.some((p: any) => p.type === 'text' && p.text.trim())
      if (type === 'turn/end') return answered && data.reason.kind === 'completed' ? 'spoken' : 'fallback'
    }
    if (agent.status !== 'idle' || agent.inbox.nextTurn.some((m: any) => m.id === wake.id)) return 'pending'
    return 'fallback'
  }

  // Return a single-use enqueue operation only for the original, idle assistant.
  async prepareReport(callerId: string, senderId: string, count: number) {
    const found = await this.ctx.sessionController.resolveAgent(callerId)
    if ('error' in found) throw found.error
    const { agent } = found
    const ready = () => {
      if (
        this.ctx.agentPresets.presetForSession(agent.session) !== 'gw-assistant' ||
        !this.ctx.workspaceRegistry.list().some((w: Workspace) => this.contains(w.id, callerId))
      )
        throw Error('原助理会话不可用')
      return agent.status === 'idle' && !agent.inbox.nextTurn.length && !agent.inbox.nextStep.length
    }
    if (!ready()) return
    const input = createUserMessage({
      source: { kind: 'agent-message', form: 'relay', senderSessionId: senderId as SessionId },
      content: [{ type: 'text', text: '收到 ' + count + ' 项交办结果。' }],
    })
    const after = agent.session.seq
    return {
      id: input.id,
      after,
      send: () => {
        if (!ready() || agent.session.seq !== after) return false
        agent.followup(input)
        return true
      },
    }
  }

  async send(request: Request): Promise<Reference> {
    const { callerId, workspaceId, message } = request
    if (!message.trim()) throw Error('消息不能为空')
    const sessionId: string =
      request.sessionId === ''
        ? await this.createSession(workspaceId, undefined, request.title)
        : request.sessionId
    const checkTarget = () => {
      if (sessionId === callerId || !this.contains(workspaceId, sessionId)) throw Error('目标会话不可用')
    }
    checkTarget()
    const found = await this.ctx.sessionController.resolveAgent(sessionId)
    if ('error' in found) throw found.error
    let checkpoint: number | undefined
    if (request.afterMessageId) {
      const { session } = found.agent
      checkpoint = session.seq
      // Only follow the latest completed input. A later turn or user intervention changes the context.
      const recent: any[] = await session.readEvents(Math.max(0, session.seq - 256), session.seq)
      const start = recent.findLastIndex((e) => e.type === 'turn/start')
      const inputs = recent
        .slice(start)
        .filter((e) => e.type === 'user/message' && (isTurnInput(e.data) || e.data.source.kind === 'goal'))
      if (
        start < 0 ||
        inputs.length !== 1 ||
        inputs[0].data.id !== request.afterMessageId ||
        recent.findLast((e) => e.type === 'turn/end')?.data.reason.kind !== 'completed'
      )
        throw Error('无法确认最后一轮仍是原交办')
    }
    const checkReady = () => {
      checkTarget()
      if (checkpoint !== undefined) {
        if (found.agent.session.seq !== checkpoint) throw Error('目标会话已出现新活动')
        const goal = this.ctx.get('goals')?.get(found.agent)
        if (goal && goal.phase !== 'complete') throw Error('原生目标仍在跟踪，未重复催办')
      }
      const { status, inbox } = found.agent
      if (this.ctx.agentPresets.presetForSession(found.agent.session) === 'gw-assistant') {
        throw Error('不能向助理会话交办任务')
      }
      if (status !== 'idle' || inbox.nextTurn.length || inbox.nextStep.length) {
        throw Error('目标会话忙，请稍后重新确认交办')
      }
    }
    checkReady()
    const session = found.agent.session
    const wd = this.ctx.workingDirectory
    if (!wd.host(session)) await requireDirectory(wd.get(session), session.header.cwd ?? wd.defaultDirectory)
    if (request.images?.length) await requireVision(this.ctx.llm, found.agent)
    checkReady()
    const input = createUserMessage({
      content: [
        { type: 'text', text: `Session ${callerId} sent a message: ` },
        { type: 'text', text: message },
        ...imageBlocks(request.images),
      ],
      source: { kind: 'agent-message', form: 'relay', senderSessionId: callerId as SessionId },
    })
    const ref = { sessionId, messageId: input.id }
    await request.beforeSend?.(ref)
    checkReady()
    request.onDispatch?.()
    found.agent.followup(input)
    return ref
  }

  // Only return visible text, never the event log, arguments, reasoning or system snapshots.
  private async page(sessionId: string, cursor: number, beforeSeq?: number, term?: string) {
    const page = await this.ctx.sessionController.events(
      {
        address: { kind: 'session', sessionId },
        throughSeq: cursor,
        beforeSeq,
        maxMessages: 24,
      },
      new AbortController().signal,
    )
    const messages: {
      role: 'user' | 'assistant' | 'relay'
      text: string
      seq: number
      time: number
      clipped: boolean
      external?: true
    }[] = []
    let lastTool, lastActivity, lastBoundary
    let call: { turn: number; step: number; callId: string } | undefined
    for (const {
      event: { type, data, seq, time },
    } of page.records) {
      lastActivity = time
      if (type === 'tool/call') {
        call = data
        lastTool = { name: data.name, seq, time, evidence: '仅调用' }
      }
      if (
        type === 'tool/result' &&
        lastTool &&
        call &&
        call.turn === data.turn &&
        call.step === data.step &&
        call.callId === data.message.toolCallId
      ) {
        lastTool = {
          ...lastTool,
          resultSeq: seq,
          evidence: data.message.isError ? '工具返回错误' : '工具返回正常',
        }
      }
      if (type === 'turn/start' || type === 'turn/end')
        lastBoundary = { seq, time, outcome: type === 'turn/start' ? 'open' : data.reason.kind }
      const role =
        type === 'assistant/message' && !data.interrupted
          ? 'assistant'
          : type !== 'user/message'
            ? null
            : data.source?.kind === 'user'
              ? 'user'
              : data.source?.kind === 'agent-message'
                ? 'relay'
                : null
      if (!role) continue
      const content = role === 'assistant' ? data.message.content : data.content
      const parts = content.filter((p: any) => p.type === 'text').map((p: any) => p.text)
      if (role === 'relay' && parts[0] === 'Session ' + data.source.senderSessionId + ' sent a message: ')
        parts.shift()
      const text = parts.join('\n')
      const start = term ? Math.max(0, text.toLowerCase().indexOf(term) - 150) : 0
      if (text)
        messages.push({
          role,
          seq,
          time,
          ...(role === 'user' && data.source.principal ? { external: true as const } : {}),
          text: text.slice(start, start + 1600),
          clipped: text.length > 1600,
        })
    }
    return {
      messages,
      lastTool,
      lastActivity,
      lastBoundary,
      nextBefore: page.hasMore ? page.records[0].event.seq : null,
    }
  }

  async history(sessionId: string, beforeSeq?: number, term?: string) {
    const state = await this.ctx.sessionController.state({ sessionId }, new AbortController().signal)
    return this.page(sessionId, state.cursor, beforeSeq, term)
  }

  async sessionQueue(sessionId: string) {
    const ctrl = this.ctx.sessionController,
      signal = new AbortController().signal
    const state = await ctrl.state({ sessionId }, signal)
    const view = await ctrl.projections({ sessionId }, signal)
    if (view?.kind !== 'sequenced') throw Error('会话状态无法核实')
    const inbox = view.values.inbox
    if (
      state.queue === null &&
      (!Array.isArray(inbox?.['next-turn']) || !Array.isArray(inbox?.['next-step']))
    )
      throw Error('无法核实离线队列')
    const items: { id: string; content: { type: string; text?: string }[] }[] = state.queue ?? [
      ...inbox['next-turn'],
      ...inbox['next-step'],
    ]
    return {
      busy: !!(state.running || state.pendingInput.length || view.values.goal?.goal?.phase === 'active'),
      queue: items.map((item) => ({
        id: item.id,
        stamp: fingerprint(JSON.stringify(item.content)),
        text: item.content
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join(' ')
          .slice(0, 120),
      })),
    }
  }
  async archive(sessionId: string, restore: boolean) {
    const registry = this.ctx.workspaceRegistry
    if (restore) await registry.unarchiveSession(sessionId)
    else await registry.archiveSession(sessionId)
  }
  async removeQueued(sessionId: string, itemId: string) {
    await this.ctx.sessionController.updateQueue(
      { sessionId, itemId, action: { kind: 'remove' } },
      new AbortController().signal,
    )
  }

  async idleForReview(sessionId: string) {
    const ctrl = this.ctx.sessionController
    const signal = new AbortController().signal
    const state = await ctrl.state({ sessionId }, signal)
    if (state.running || state.pendingInput.length) return false
    if (state.queue !== null) return state.queue.length === 0
    // Inactive sessions have no live queue. Check the persisted inbox instead.
    const view = await ctrl.projections({ sessionId }, signal)
    const inbox = view?.kind === 'sequenced' ? view.values.inbox : undefined
    return inbox?.['next-turn']?.length === 0 && inbox?.['next-step']?.length === 0
  }

  async status(sessionId: string) {
    const ctrl = this.ctx.sessionController
    const signal = new AbortController().signal
    const state = await ctrl.state({ sessionId }, signal)
    const view = await ctrl.projections({ sessionId }, signal)
    const values = view?.kind === 'sequenced' ? view.values : undefined
    const head = await this.page(sessionId, state.cursor)
    let page = head
    const messages = [...page.messages]
    // Long tool runs can push this turn's user instruction off the first page.
    for (let i = 1; i < 5 && page.nextBefore !== null && !messages.some((m) => m.role === 'user'); i++) {
      page = await this.page(sessionId, state.cursor, page.nextBefore)
      messages.unshift(...page.messages)
    }
    return {
      running: state.running,
      pending: state.pendingInput,
      queued: state.queue?.length ?? null,
      cursor: state.cursor,
      lastActivity: head.lastActivity,
      lastTool: head.lastTool,
      lastBoundary: head.lastBoundary ?? page.lastBoundary,
      nextBefore: page.nextBefore,
      projectionSeq: view?.asOfSeq,
      goal: values?.goal?.goal ?? null,
      todos: values?.todos ?? null,
      instructions: messages.filter((m) => m.role === 'user').slice(-4),
      lastRelay: messages.findLast((m) => m.role === 'relay'),
      lastReply: messages.findLast((m) => m.role === 'assistant'),
    }
  }

  async inspect(sessionId: string, messageId: string, readProgress = false): Promise<Result> {
    const ctrl = this.ctx.sessionController
    const signal = new AbortController().signal
    const state = await ctrl.state({ sessionId }, signal)
    const matches = (item: { id: string }) => item.id === messageId
    if (state.queue?.some(matches)) {
      return { status: 'delivered', detail: '已由目标会话接收，仍在排队' }
    }
    // Hold the sampled cursor across pages. Keep only one turn's outcome, not its full logs.
    const request = { address: { kind: 'session', sessionId }, throughSeq: state.cursor }
    let beforeSeq: number | undefined
    const activity: any[] = []
    const inserted = this.inserts.get(this.ctx.agents?.get(sessionId)?.session)
    let reply = ''
    let reason: string | undefined
    let errorCode: string | undefined
    // Events arrive newest first. Only the very next mutation of this queue
    // can prove that the original slot was dropped without a replacement.
    let nextTurnSplice: SessionEventMap['agent/inbox/spliced'] | undefined
    let conflict: string | undefined
    let mixed = false
    const results = new Map<string, boolean>()
    // Events are scanned newest first. Only an identical later search can clear a search error.
    const searches = new Map<string, number>()
    let failures = 0
    let failedReadStep: number | undefined
    let wroteBeforeRead = false
    const callKey = (turn: number, step: number, id: string) => [turn, step, id].join('/')
    while (true) {
      const page = await ctrl.events({ ...request, beforeSeq }, signal)
      for (let i = page.records.length - 1; i >= 0; i--) {
        const { type, data } = page.records[i].event
        if (
          readProgress &&
          reason === 'aborted' &&
          ['tool/call', 'tool/result', 'assistant/message', 'user/message'].includes(type)
        )
          activity.push(page.records[i].event)
        if (type === 'turn/start') {
          activity.length = 0
          reply = ''
          reason = undefined
          errorCode = undefined
          conflict = undefined
          mixed = false
          results.clear()
          searches.clear()
          failures = 0
          failedReadStep = undefined
          wroteBeforeRead = false
        } else if (type === 'agent/inbox/spliced') {
          const next = nextTurnSplice
          if (data.target === 'next-turn') nextTurnSplice = data
          const index = data.inserted.findIndex(matches)
          if (index < 0) continue
          const slot = data.start + index
          if (
            data.target === 'next-turn' &&
            next?.outcome === 'canceled' &&
            !next.inserted.length &&
            slot >= next.start &&
            slot < next.start + (next.removedCount ?? 0)
          ) {
            if (reason === 'error')
              return {
                status: 'failed',
                detail:
                  errorCode === 'WORKING_DIRECTORY_UNAVAILABLE' && readProgress
                    ? '工作目录不可用，启动失败。原消息已撤出队列，修复目录后可重新交办。'
                    : ((readProgress && failureReason(errorCode)) || '目标会话启动失败。') +
                      '原消息已撤出队列。',
              }
            return { status: 'cancelled', detail: '原消息已从执行队列撤销。' }
          }
          // The driver may have claimed the input before user/message is visible.
          return state.running
            ? { status: 'delivered', detail: '已接收，等待目标轮次记录' }
            : { status: 'review', detail: '有收件记录，尚未核对到执行轮次' }
        } else if (type === 'turn/end') {
          reason = data.reason.kind
          errorCode = hostErrorCode(data.reason.error)
        } else if (type === 'assistant/message' && !reply && !data.interrupted) {
          reply = data.message.content
            .filter((part: any) => part.type === 'text')
            .map((part: any) => part.text)
            .join('\n')
            .trim()
        } else if (type === 'tool/result') {
          if (data.message.isError) failures++
          results.set(callKey(data.turn, data.step, data.message.toolCallId), data.message.isError)
        } else if (type === 'tool/call') {
          const key = callKey(data.turn, data.step, data.callId)
          const failed = results.get(key)
          results.delete(key)
          if (data.name === 'web_search' && typeof data.arguments === 'string' && data.arguments) {
            if (failed === false && !searches.has(data.arguments)) searches.set(data.arguments, data.step)
            if (failed && (searches.get(data.arguments) ?? -1) > data.step) failures--
          }
          if (!readProgress) continue
          if (data.name === 'read' && failed) failedReadStep ??= data.step
          if (
            data.name === 'write' &&
            failed === false &&
            failedReadStep !== undefined &&
            data.step < failedReadStep
          )
            wroteBeforeRead = true
        } else if (type === 'user/message' && data.id !== messageId) {
          if (isTurnInput(data) && (data.source.kind !== 'agent-message' || !inserted?.has(data.id))) {
            mixed = true
            conflict = '同轮还有其他输入，请核对结果归属'
          }
        } else if (type === 'user/message' && data.id === messageId) {
          if (failures > 0) conflict ??= '该轮有工具调用失败，请核对结果'
          if (reason === undefined) {
            if (state.pendingInput.length) return waitingFor(state.pendingInput)
            if (state.running)
              return {
                status: 'running',
                detail: '目标会话正在处理',
                ...(readProgress && !conflict && reply ? { progress: reply.slice(0, 400) } : {}),
              }
          }
          if (reason === 'error')
            return {
              status: 'failed',
              detail:
                (readProgress && !mixed && failureReason(errorCode)) || '目标会话执行失败，请查看该轮错误',
            }
          if (reason === 'aborted') {
            const last = readProgress && !mixed ? observe(activity.reverse()).activity : undefined
            return { status: 'cancelled', detail: last ? '该轮已取消。停止前 · ' + last : '该轮已取消' }
          }
          if (reason === 'blocked') return { status: 'blocked', detail: '目标会话拒绝继续执行' }
          if (conflict && !mixed && reason === 'completed' && readProgress) {
            const result = reportedResult(reply, '')
            if (result.status === 'partial') return result
            if (reply) conflict += '\n执行方答复（尚未验收）\n' + boundedAnswer(reply)
          }
          if (conflict)
            return {
              status: 'review',
              detail: conflict,
              ...(reason ? { ended: true as const } : {}),
              ...(wroteBeforeRead && !mixed
                ? { progress: '写入工具返回正常，后续读取失败。请核对文件内容。' }
                : {}),
            }
          if (reason === 'completed') {
            const body =
              data.content
                ?.filter((part: any) => part.type === 'text')
                .map((part: any) => part.text)
                .join('') ?? ''
            const result = reportedResult(reply, body)
            if (result.status === 'review') result.ended = true
            if (reply && result.status === 'review') result.answered = true
            return result
          }
          return { status: 'review', detail: '待核对结果', ...(reason ? { ended: true as const } : {}) }
        }
      }
      if (!page.hasMore) return { status: 'review', detail: '未找到对应的输入记录' }
      beforeSeq = page.records[0].event.seq
    }
  }
}

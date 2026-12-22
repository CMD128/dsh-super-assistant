import { cadence, briefingRecord, due, fingerprint, type Briefing, type Generate } from './briefing.ts'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { realpathSync, statSync, lstatSync, mkdirSync } from 'node:fs'
import { z } from 'zod'
import {
  checkRoot,
  makeDirectory,
  namesProject,
  projectBody,
  projectLocation,
  shortReply,
  projectName,
  projectsSchema,
} from './projects.ts'
import type { Delivery } from './delivery.ts'
import type { Memory, Note } from './memory.ts'

const id = z.string().trim().min(1)
const pinSchema = z.object({ workspaceId: id, sessionId: id.optional() })
const settingsSchema = z.object({
  main: z.string(),
  briefing: cadence.optional(),
  groups: z.array(z.object({ name: id.max(60), members: z.array(pinSchema) })).optional(),
  autoSummary: z.boolean().optional(),
  autoHide: z.enum(['now', 'hour', 'day', 'never']).optional(),
  projects: projectsSchema.optional(),
  mode: z.enum(['confirm', 'assistant', 'unrestricted']).optional(),
  sources: z.array(z.object({ id, path: id, writable: z.boolean() })),
  workspaces: z.array(z.object({ id, deliver: z.boolean(), read: z.boolean().optional() })),
})
const revision = z.number().int().nonnegative()
export const recordSchema = z.discriminatedUnion('kind', [
  briefingRecord,
  z.object({
    kind: z.literal('config'),
    settings: settingsSchema,
    revision,
    pins: z.array(pinSchema).optional(),
  }),
  z.object({
    kind: z.literal('task'),
    id,
    callerId: id,
    workspaceId: id,
    sessionId: z.string(),
    messageId: z.string(),
    title: id,
    status: id,
    detail: z.string(),
    updatedAt: z.number(),
    hidden: z.boolean().optional(),
    aiPending: z.boolean().optional(),
    answered: z.literal(true).optional(),
    chatPending: z.boolean().optional(),
    ai: z.string().optional(),
    receipt: revision.optional(),
    seen: revision.optional(),
    warning: z.string().optional(),
    repeat: revision.optional(),
    brief: z.string().optional(),
  }),
])
type Row = z.infer<typeof recordSchema>
type Task = Extract<Row, { kind: 'task' }>
type Observed = Task & { syncError?: string; live?: Awaited<ReturnType<Assistant['observation']>> }
type Store = {
  delete(key: string): Promise<boolean>
  get(key: string): Row | undefined
  put(key: string, value: Row): Promise<void>
  entries(): Iterable<[string, Row]>
}
type Transport = Pick<
  Delivery,
  | 'afterStop'
  | 'live'
  | 'control'
  | 'list'
  | 'send'
  | 'postResult'
  | 'inspect'
  | 'contains'
  | 'status'
  | 'history'
  | 'presets'
  | 'register'
  | 'createSession'
>
const proposal = z.discriminatedUnion('kind', [
  z.object({
    kind: z.enum(['message', 'task']),
    workspaceId: id,
    sessionId: z.string(),
    body: id.max(6000),
    replaceId: id.optional(),
    brief: z.string().optional(),
  }),
  z.object({
    kind: z.literal('write'),
    source: id,
    title: id.max(128),
    body: id.max(6000),
    noteId: id.optional(),
  }),
  z.object({
    kind: z.literal('project'),
    projectName,
    parentDir: z.string().trim().min(1).optional(),
    brief: z.string().optional(),
    preset: id.optional(),
    body: id.max(6000).optional(),
  }),
  z.object({ kind: z.literal('forget'), noteId: id }),
])
type Proposal = z.infer<typeof proposal>
type Draft = (
  | Exclude<Proposal, { kind: 'project' }>
  | (Extract<Proposal, { kind: 'project' }> & { preset: string })
) & {
  id: string
  callerId: string
  revision: number
  title: string
  target: string
  body: string
  previous?: string
}
type Target = { sessionId: string; start: number; inputId: string }
const sameTarget = (a: Target, b: Target) =>
  a.sessionId === b.sessionId && a.start === b.start && a.inputId === b.inputId
export type OwnerTurn = {
  targets?: Target[]
  taskId?: string
  text: string
  consumed?: boolean
  pendingDelivery?: string
}
const followUpCommand =
  /^(?:请)?(?:直接帮我问|直接问|直接发|直接发送|确认发送|确认交办|就按这个发|就这么发)[。！!]?$/u

// Opting in delegates routing and wording, never the workspace or source grants.
function allowsDelegation(draft: Draft, text: string) {
  if (!text || draft.kind === 'forget' || followUpCommand.test(text)) return false
  // A literal task can constrain the recipient without cancelling the delegation.
  // Only separate it from the instruction when it is forwarded intact.
  let instruction = text
  if (/^(?:请帮我|请|帮我)?交办/u.test(text)) {
    const literal = /任务原文(?:是|为)?[：:\s]*(?:「([^「」]+)」|“([^“”]+)”)/u.exec(text)
    if (literal) {
      if (draft.kind !== 'task' || draft.body !== (literal[1] ?? literal[2])) return false
      instruction = text.slice(0, literal.index) + text.slice(literal.index + literal[0].length)
    }
  }
  // These are constraints on the recipient, not a request to withhold the message.
  if ((draft.kind === 'message' || draft.kind === 'task') && draft.body.includes('只读')) {
    instruction = instruction.replace(
      /不要(?:部署|重启服务)(?=$|[，,、。；;！？?!\n])/gu,
      (clause) => draft.body.includes(clause) ? '' : clause,
    )
  }
  return !/起草|草稿|先确认|不要|不得|不用|不必|不需要|不发送|不交办|别发|别交办|别建|别记|别动|暂不|先不|先别|只说|只问问|假设|如果|会怎么|发给哪|怎么做[？?]|[仅只](讨论|咨询)|不执行|别执行|do not|don't|draft only/i.test(
    instruction,
  )
}

// Assistant mode screens all proposals. Unrestricted mode still screens notes.
const sensitive =
  /密码|密钥|令牌|验证码|账户|银行卡|身份证|隐私|私密|凭据|删除|清空|支付|转账|部署|重启|上传|外发|授权|password|secret|api.?key|token|credential|cookie|private key|sk-[\w-]+|\d{11,}/i

function conflictsWithReadOnlyRequest(draft: Draft, text: string) {
  if (draft.kind === 'write' || draft.kind === 'forget' || !text.includes('只读') || !draft.body) return false
  if (text.includes(draft.body) && draft.body.includes('只读')) return false
  // Preserve explicit read-only scope when the model rewrites the user's request.
  const rest = draft.body.replace(
    /(^|[，,、。；;：:\n])[ \t]*(?:哪些已(?:经)?部署(?:或未部署)?|不要部署|不要重启服务)[ \t]*(?=$|[，,、。；;！？?!\n])/gu,
    '$1',
  )
  return !draft.body.includes('只读') || sensitive.test(rest)
}

// Restore a reply directive only when it surrounds one literal occurrence.
function deliveryBody(text: string, body: string) {
  const i = text.indexOf(body)
  if (i < 0 || i !== text.lastIndexOf(body)) return body
  const prefix = text.slice(0, i).match(/[只仅]需?回复[：:\s]*([「“"]?)$/u)
  if (!prefix) return body
  const close = ({ '「': '」', '“': '”', '"': '"' } as Record<string, string>)[prefix[1]] ?? ''
  if (!text.slice(i + body.length).startsWith(close)) return body
  return prefix[0] + body + close
}

function directRequest(draft: Draft, text: string, command = text) {
  if (draft.kind === 'forget' || !text.includes(draft.body)) return false
  if (
    sensitive.test([text, draft.title, draft.previous].join('\n')) ||
    /起草|草稿|先确认|不要|不得|先别|暂不|不必|别发|别记|示例|假设|如果|能否|是否|draft|do not|don't/i.test(
      text,
    )
  )
    return false
  if (draft.kind !== 'write' && /[?？]$|可不可以|能不能|先不|别建|不用|不需要|取消/.test(text)) return false
  if (draft.kind !== 'write' && shortReply.test(text) && !shortReply.test(draft.body)) return false
  if (draft.kind !== 'write' && /[只仅]需?回复/.test(text)) {
    if (!/[只仅]需?回复/.test(draft.body)) return false
    const end = text.indexOf(draft.body) + draft.body.length
    if (!/^[”」"]?[。.!！]?(?:这是一次消息[。.]?)?$/.test(text.slice(end).trim())) return false
  }
  if (draft.kind === 'project') return namesProject(command, draft.projectName, draft.body)
  if (draft.kind === 'write') {
    if (draft.noteId && !/更正|改为|改成|更新|修正|correct|update/i.test(text)) return false
    return /^(?:请|帮我|请帮我)?(?:记住|记录|记下|记一下|保存|更正|修正|更新|我喜欢|我习惯|我的偏好|以后请|remember\b|update\b|correct\b)/i.test(
      text,
    )
  }
  const newSession = /(?:创建|新建|开设|开启|开)(?:一个|个)?新?(?:项目)?会话|new session/i
  if (!draft.sessionId && /打开|重开|切换|进入|已存在|已有会话/.test(text)) return false
  if (!draft.sessionId !== newSession.test(text)) return false
  if (
    !draft.sessionId &&
    /^(?:请帮我|请|帮我)?(?:在[^，。！？\n]+?)?(?:创建|新建|开设|开启|开)(?:一个|个)?新?(?:项目)?会话/.test(
      text,
    )
  )
    return true
  return /^(?:请|帮我|请帮我)?(?:让|交办|安排|委派|派给|问一下|问问|发给|发送|告诉|通知|转告|新建|开个新|send\b|ask\b|delegate\b)/i.test(
    text,
  )
}

function newSessionTitle(draft: { body: string; brief?: string }, fallback = '助理交办') {
  const line = (draft.brief?.trim() || draft.body.trim()).split(/[\r\n]/, 1)[0]
  if (!line || sensitive.test(line)) return fallback
  return Array.from(line).slice(0, 36).join('')
}

function personalPaths() {
  return { root: join(homedir(), 'DSH-Projects'), memory: join(homedir(), 'DSH-Memory') }
}

function resultText(text: string) {
  return text.replace(/^(?:请核对结果依据。|已收到文字回复，请核对内容。)\s*(?=.)/, '').trim()
}
function summary(t: Task) {
  const initial =
    t.status === 'delivered' ||
    t.status === 'pending' ||
    (t.status === 'running' && t.detail === '目标会话正在处理')
  const text = resultText((initial && t.brief) || t.detail)
  const line = text
    .split('\n')[0]
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|\x60/g, '')
    .trim()
  return line.length > 88 ? line.slice(0, 87) + '…' : line
}

function finished(status: string) {
  return ['failed', 'completed', 'cancelled', 'closed'].includes(status)
}
// Reading a returned answer ends tracking. It does not certify the work.
function endTracking(row: Task): Task {
  return { ...row, status: 'closed', hidden: true, seen: row.receipt, aiPending: false }
}
function archiveReadResult(row: Task): Task {
  // hideAt applies read status to completed tasks, unless explicitly restored.
  return row.status === 'review' && row.answered ? endTracking(row) : row
}
function hideAt(t: Task, delay: 'now' | 'hour' | 'day' | 'never' = 'hour') {
  if (t.hidden !== undefined) return t.hidden ? 0 : undefined
  if (t.status === 'completed' && t.receipt && t.seen === t.receipt) return 0
  if (t.status === 'closed' || t.status === 'cancelled') return 0
  if (t.status !== 'completed' || delay === 'never') return undefined
  return t.updatedAt + { now: 0, hour: 3600000, day: 86400000 }[delay]
}

function receiptFlags(task: Task, delay: Parameters<typeof hideAt>[1]) {
  return {
    hidden: (hideAt(task, delay) ?? Infinity) <= Date.now(),
    unread: !!task.receipt && task.seen !== task.receipt,
  }
}

export class Assistant {
  private store: Store
  private transport: Transport
  private memory: Memory
  private generate?: Generate
  constructor(store: Store, transport: Transport, memory: Memory, generate?: Generate) {
    this.generate = generate
    this.store = store
    this.transport = transport
    this.memory = memory
  }

  private config() {
    const row = this.store.get('config')
    if (!row)
      return {
        revision: 0,
        pins: [],
        settings: settingsSchema.parse({ main: '', sources: [], workspaces: [] }),
      }
    if (row.kind !== 'config') throw Error('设置记录损坏')
    return row
  }

  private saving = false
  async save(request: unknown) {
    const { settings, revision: expected } = z.object({ settings: settingsSchema, revision }).parse(request)
    const current = this.config()
    if (this.saving || current.revision !== expected) throw Error('设置已变化，请刷新后再试')
    this.saving = true
    try {
      const { workspaces, sessions } = await this.transport.list()
      if (settings.main && !sessions.some((s) => s.assistant && s.id === settings.main))
        throw Error('主会话必须是有效的私人助理会话')
      for (const rows of [settings.workspaces, settings.sources]) {
        if (new Set(rows.map((row) => row.id)).size !== rows.length) throw Error('工作区或资料名称重复')
      }
      const active = new Set(workspaces.map((w) => w.id))
      // DSH can remove a workspace while its grant is still in the saved configuration.
      settings.workspaces = settings.workspaces.filter(({ id }) => {
        if (active.has(id)) return true
        if (current.settings.workspaces.some((w) => w.id === id)) return false
        throw Error('工作区不存在，请刷新后重新选择')
      })
      // An old status-only or send-only grant may be kept, never created or expanded implicitly.
      for (const grant of settings.workspaces) {
        if (grant.read) continue
        const previous = current.settings.workspaces.find((w) => w.id === grant.id)
        if (!previous || previous.read || previous.deliver !== grant.deliver)
          throw Error('工作区权限已简化，请刷新后选择不开放、允许阅读或允许管理')
      }
      const defaults = personalPaths()
      const create = new Set<string>()
      function prepare(path: string, recommended: string) {
        if (path !== recommended) return false
        const entry = lstatSync(path, { throwIfNoEntry: false })
        if (entry && !entry.isDirectory()) throw Error('推荐路径已被占用，请选择其他专用目录')
        if (!entry) create.add(path)
        return !entry
      }
      if (settings.projects) {
        if (!settings.projects.read) throw Error('新项目需允许管理，请刷新设置后重新选择')
        await this.requirePreset(settings.projects.preset)
        if (!prepare(settings.projects.root, defaults.root))
          settings.projects.root = checkRoot(settings.projects.root)
      }
      for (const s of settings.sources) {
        if (prepare(s.path, defaults.memory)) continue
        if (!isAbsolute(s.path) || !statSync(s.path).isDirectory()) throw Error('请选择已存在的绝对目录')
        s.path = realpathSync(s.path)
      }
      for (const path of create) mkdirSync(path, { mode: 0o700 })
      const visible = (p: z.infer<typeof pinSchema>) =>
        settings.workspaces.some((w) => w.id === p.workspaceId) &&
        (!p.sessionId ||
          sessions.some((s) => s.workspaceId === p.workspaceId && s.id === p.sessionId && !s.assistant))
      const pins = current.pins?.filter(visible)
      if (settings.groups) {
        if (new Set(settings.groups.map((g) => g.name)).size !== settings.groups.length)
          throw Error('分组名称重复')
        for (const group of settings.groups) group.members = group.members.filter(visible)
      }
      await this.store.put('config', { kind: 'config', settings, revision: expected + 1, pins })
      this.attempted = ''
      if (!this.cachedBrief() && this.store.get('briefing')) await this.store.delete('briefing')
      this.guards.clear()
      this.drafts.clear()
    } finally {
      this.saving = false
    }
    return this.snapshot()
  }

  search(query: string) {
    return this.memory.search(this.config().settings.sources, query)
  }
  read(noteId: string) {
    return this.memory.read(this.config().settings.sources, noteId)
  }
  cite({ id, source, title, text }: Note) {
    return { id, source, title, citation: source + '《' + title + '》', text }
  }
  context(query: string) {
    const { sources, main, mode, projects } = this.config().settings
    const core = this.search('').filter((n) => /^(USER|MEMORY)\.md$/i.test(n.path))
    const matches = query ? this.search(query.slice(0, 250)) : []
    const notes = [...new Map([...core, ...matches].map((n) => [n.id, n])).values()].slice(0, 5)
    return JSON.stringify({
      main,
      mode: mode ?? 'confirm',
      newProjects: projects?.read ? { preset: projects.preset, read: projects.read } : false,
      sources: sources.map(({ id, writable }) => ({ id, writable })),
      notes: notes.map((n) => this.cite(n)),
    })
  }

  private dispatching = new Set<string>()
  private submitting = new Set<string>()
  private drafts = new Map<string, Draft>()
  async directory(includePresets = false) {
    const all = await this.transport.list()
    const presets =
      includePresets && this.config().settings.projects?.read ? await this.transport.presets() : undefined
    const grants = this.config().settings.workspaces
    const allowed = (key: string) => grants.find((w) => w.id === key)
    return {
      ...(presets ? { projectPresets: presets } : {}),
      workspaces: all.workspaces
        .filter((w) => allowed(w.id))
        .map((w) => ({ ...w, deliver: allowed(w.id)!.deliver, read: allowed(w.id)!.read === true })),
      sessions: all.sessions.filter((s) => !s.assistant && allowed(s.workspaceId)),
    }
  }

  private async scope(workspaceId?: string) {
    const directory = await this.directory()
    const revision = this.config().revision
    const workspaces = directory.workspaces.filter((w) => !workspaceId || w.id === workspaceId)
    if (workspaceId && !workspaces.length) throw Error('工作区不可见')
    const rows = directory.sessions
      .filter((s) => workspaces.some((w) => w.id === s.workspaceId))
      .map((s) => ({ ...s, read: workspaces.find((w) => w.id === s.workspaceId)!.read }))
    const check = () => {
      if (this.config().revision !== revision) throw Error('权限已变化，请重新查询')
    }
    const verify = (row: (typeof rows)[number]) => {
      check()
      if (!this.transport.contains(row.workspaceId, row.id)) throw Error('会话已移出或归档，请重新查询')
    }
    return { rows, workspaces, check, verify }
  }

  async command(callerId: string, turn: OwnerTurn, previous?: OwnerTurn, signal?: AbortSignal) {
    const text = turn.text.trim()
    const stop =
      /^(?:请|帮我|请帮我)?(?:暂停|停|停下|停止|中断|打断)(?:当前任务|这项任务|本轮|执行|一下)?(?:吧)?[。！!]?$/u.test(
        text,
      )
    const named = /^(?:请|帮我|请帮我)?(?:暂停|停止|中断)「([^」]+)」(?:会话)?[。！!]?$/u.exec(text)
    const report = /^(?:请)?(?:让它|让他|叫它)(?:先)?汇报(?:进展|一下)?[。！!]?$/u.test(text)
    const append = /^补充要求[：:]\s*(.+)$/u.exec(text)
    const summarize = /^(?:暂停|停下|停止|中断)(?:后|来，|，)让它总结(?:一下)?[。！!]?$/u.test(text)
    if (!stop && !named && !report && !append && !summarize) return
    turn.consumed = true
    // A follow-up after a rejected control must not revive the fallback to another task.
    turn.targets = []
    if (this.config().settings.mode !== 'assistant' && this.config().settings.mode !== 'unrestricted')
      return { state: 'confirm', notice: '逐项确认模式，请从监视栏或项目详情选择操作。' }
    let targets = previous?.targets
    if (named) {
      const rows = (await this.directory()).sessions.filter((s) => s.title === named[1])
      const selected = rows.length === 1 ? await this.observation(rows[0].id, rows[0].workspaceId) : undefined
      targets = selected?.ref ? [selected.ref] : []
    } else if (previous?.taskId) {
      const live = (await this.tasks()).find((t) => t.id === previous.taskId && t.callerId === callerId)?.live
        ?.ref
      targets = live && !targets?.some((t) => !sameTarget(t, live)) ? [live] : []
    } else if (!targets) {
      targets = (await this.tasks())
        .filter((r) => r.callerId === callerId)
        .flatMap((r) => (r.live?.ref ? [r.live.ref] : []))
    }
    turn.targets = [...targets]
    if (targets.length !== 1)
      return { state: 'choose', notice: '无法确定唯一可控的执行轮次。请点任务卡，或说“暂停「会话名」”。' }
    if (append && this.config().settings.mode !== 'unrestricted' && sensitive.test(append[1]))
      return { state: 'confirm', notice: '涉及敏感内容，请在原会话核对并发送。' }
    if (summarize) {
      const { revision } = this.config()
      const ref = targets[0]
      const sessionId = ref.sessionId
      const original = (await this.tasks()).find(
        (t) => t.callerId === callerId && t.live?.ref && sameTarget(t.live.ref, ref),
      )
      if (!original) throw Error('只能对本会话交办的当前任务停止并总结')
      await this.control({ ref, action: 'stop' })
      const valid = await this.transport.afterStop(ref)
      const { workspaceId } = original
      const target = await this.target(workspaceId, sessionId)
      const body = '只总结刚才已取得的结果、依据和未完成项，不重做任务，不执行新操作。'
      const draft = {
        kind: 'task' as const,
        callerId,
        workspaceId,
        sessionId,
        target,
        revision,
        body,
        title: '停止后总结 · ' + original.title,
        id: randomUUID(),
      }
      const unchanged = () => valid() && !signal?.aborted && this.config().revision === revision
      if (!unchanged()) throw Error('目标或授权已变化，未追加总结请求')
      this.drafts.set(draft.id, draft)
      try {
        await this.dispatch(draft, unchanged)
        return { state: 'sent', notice: '原轮已中断，已单独交办总结，不重新执行原任务。' }
      } finally {
        this.drafts.delete(draft.id)
      }
    }
    return this.control(
      { ref: targets[0], action: report ? 'report' : append ? 'append' : 'stop', body: append?.[1] },
      callerId,
    )
  }
  // A restart or a change to grants always disarms automatic cancellation.
  private guards = new Map<string, { auto: boolean; muted?: number }>()
  private async summarize(task: Task) {
    const matches = (row: Task) => row.status === task.status && row.receipt === task.receipt
    let claimed = false
    await this.changeTask(task.id, (row) => {
      if (!row.aiPending || !matches(row)) return row
      claimed = true
      return { ...row, aiPending: false }
    })
    const { revision, settings } = this.config()
    const visible = () =>
      settings.autoSummary &&
      this.config().revision === revision &&
      this.reports(task.callerId).some(
        (r) => r.taskId === task.id && r.receipt === task.receipt && r.status === task.status,
      )
    if (!claimed || !this.generate || !visible()) return
    const facts = JSON.stringify([
      { title: task.title, status: task.status, progress: task.detail.slice(0, 400) },
    ])
    const ai = (await this.generate(facts)).trim().slice(0, 240)
    if (!ai) throw Error('未生成总结，保留原始回执')
    await this.changeTask(task.id, (row) => (matches(row) && visible() ? { ...row, ai } : row))
  }
  private async postResult(task: Task, receipt: number) {
    let claimed = false
    await this.changeTask(task.id, (row) => {
      if (!row.chatPending || row.receipt !== receipt) return row
      claimed = true
      return { ...row, chatPending: false }
    })
    if (!claimed) return
    const allowed = () =>
      this.reports(task.callerId).some((r) => r.taskId === task.id && r.receipt === receipt)
    await this.transport.postResult(task.callerId, task.id, receipt, allowed)
  }
  async supervise() {
    const tasks = await this.tasks()
    for (const { id, live, status } of tasks) {
      const guard = this.guards.get(id)
      if (!guard) continue
      if (finished(status)) {
        this.guards.delete(id)
        continue
      }
      if (
        status !== 'running' ||
        !guard.auto ||
        !live?.ref ||
        !live.threshold ||
        !live.alert ||
        live.stopping
      )
        continue
      guard.auto = false
      await this.control({ ref: live.ref, action: 'stop' }, undefined, {
        guard,
        id,
        repeat: live.repeatStart!,
      })
    }
    for (const task of tasks) {
      if (task.chatPending && task.receipt && !task.syncError) await this.postResult(task, task.receipt)
    }
    for (const task of tasks) {
      if (
        !task.syncError &&
        task.aiPending &&
        task.receipt &&
        ['completed', 'failed', 'review', 'cancelled'].includes(task.status)
      )
        await this.summarize(task)
    }
  }
  async control(
    request: unknown,
    callerId?: string,
    automatic?: { guard: object; id: string; repeat: number },
  ) {
    const { ref, action, body } = z
      .object({
        ref: z.object({ sessionId: id, start: revision, inputId: id }),
        action: z.enum(['stop', 'report', 'append', 'arm', 'disarm', 'mute']),
        body: id.max(6000).optional(),
      })
      .parse(request)
    const { revision: rev, settings } = this.config()
    const row = (await this.directory()).sessions.find((s) => s.id === ref.sessionId)
    const allowed = () =>
      !!row &&
      (!automatic || this.guards.get(automatic.id) === automatic.guard) &&
      !this.saving &&
      this.config().revision === rev &&
      this.transport.contains(row.workspaceId, row.id) &&
      settings.workspaces.some((w) => w.id === row.workspaceId && w.read && w.deliver)
    if (!allowed()) throw Error('目标不可用或没有管理权限')
    if (action === 'arm' || action === 'disarm' || action === 'mute') {
      const task = (await this.tasks()).find((t) => t.live?.ref && sameTarget(t.live.ref, ref))
      if (!task || !allowed()) throw Error('交办或权限已变化')
      this.guards.set(task.id, {
        auto: action === 'arm',
        muted: action === 'mute' ? task.live?.repeatStart : undefined,
      })
      return {
        state: 'updated',
        notice:
          action === 'arm'
            ? '仅本次任务有效，重复 12 次且持续至少 60 秒时尝试停止。'
            : action === 'mute'
              ? '已忽略这一段重复，自动停止已关闭。'
              : '自动停止已关闭',
      }
    }
    if (action === 'append' && !callerId) throw Error('请通过助理会话补充要求')
    return this.transport.control(ref, action, allowed, callerId || settings.main, body, automatic?.repeat)
  }
  private async observation(sessionId: string, workspaceId: string, messageId?: string) {
    const grant = this.config().settings.workspaces.find((w) => w.id === workspaceId)
    if (!grant?.read) return
    const live = await this.transport.live?.(sessionId, messageId)
    if (live)
      return { ...live, ref: grant.deliver ? live.ref : undefined, managedTask: !!messageId, auto: false }
  }

  async session(sessionId: string, method: 'status' | 'history', beforeSeq?: number) {
    const { rows, verify } = await this.scope()
    const row = rows.find((s) => s.id === sessionId)
    if (!row?.read) throw Error('未获得该会话的阅读权限')
    verify(row)
    const result =
      method === 'status'
        ? await this.transport.status(row.id)
        : await this.transport.history(row.id, beforeSeq)
    const live = method === 'status' ? await this.observation(row.id, row.workspaceId) : undefined
    verify(row)
    return { ...row, ...result, live }
  }

  async findSessions(
    query: string,
    workspaceId?: string,
    offset = 0,
    sessionId?: string,
    beforeSeq?: number,
  ) {
    if (beforeSeq !== undefined && !sessionId) throw Error('翻查更早的记录时需指定会话')
    const term = id.max(400).parse(query).toLowerCase()
    const { rows, verify, check } = await this.scope(workspaceId)
    const readable = rows.filter((s) => s.read && (!sessionId || s.id === sessionId))
    if (sessionId && !readable.length) throw Error('未获得该会话的阅读权限')
    const batch = readable.slice(offset, offset + 12)
    const hits = []
    const moreHistory = []
    for (const row of batch) {
      verify(row)
      const { messages, nextBefore } = await this.transport.history(row.id, beforeSeq, term)
      const matches = messages.filter((m) => m.text.toLowerCase().includes(term)).slice(-3)
      if (matches.length) hits.push({ ...row, messages: matches })
      if (nextBefore !== null) moreHistory.push({ sessionId: row.id, beforeSeq: nextBefore })
    }
    check()
    batch.forEach(verify)
    const next = offset + batch.length
    return {
      hits,
      moreHistory,
      scanned: batch.length,
      readable: readable.length,
      nextOffset: next < readable.length ? next : null,
    }
  }

  async overview(workspaceId?: string, offset = 0, sessionId?: string) {
    const { rows: all, workspaces, verify, check } = await this.scope(workspaceId)
    const rows = sessionId ? all.filter((s) => s.id === sessionId) : all
    if (sessionId && !rows[0]?.read) throw Error('未获得该会话的阅读权限')
    rows.sort((a, b) => Number(b.busy) - Number(a.busy) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    const batch = rows.slice(offset, offset + 10)
    const sessions = []
    for (const row of batch) {
      verify(row)
      if (!row.read) {
        sessions.push({ ...row, status: undefined })
        continue
      }
      const status = await this.transport.status(row.id)
      sessions.push({
        ...row,
        status: {
          running: status.running,
          live: status.running ? await this.observation(row.id, row.workspaceId) : undefined,
          pending: status.pending,
          goal: status.goal,
          lastActivity: status.lastActivity,
          instructions: status.instructions.slice(-1),
          lastRelay: status.lastRelay,
          lastReply: status.lastReply,
          lastTool: status.lastTool,
          lastBoundary: status.lastBoundary,
          todos: status.todos?.slice(0, 5),
        },
      })
    }
    check()
    batch.forEach(verify)
    const next = offset + batch.length
    return {
      workspaces: workspaces.map((w) => {
        const group = rows.filter((s) => s.workspaceId === w.id)
        return { ...w, total: group.length, running: group.filter((s) => s.busy).length }
      }),
      sessions,
      nextOffset: next < rows.length ? next : null,
    }
  }

  private async target(workspaceId: string, sessionId: string) {
    const directory = await this.directory()
    const project = directory.workspaces.find((w) => w.id === workspaceId && w.deliver)
    if (!project) throw Error('没有交办权限')
    if (!sessionId) return project.name + ' · ' + project.id + ' / 新建会话'
    const target = directory.sessions.find((s) => s.workspaceId === workspaceId && s.id === sessionId)
    if (!target) throw Error('目标会话不存在或不可用')
    return project.name + ' / ' + target.title + ' · ' + target.id
  }

  private async requirePreset(id: string) {
    if (!(await this.transport.presets()).some((p) => p.id === id)) throw Error('请选择可用的普通会话预设')
  }

  private async launch(draft: Extract<Draft, { kind: 'project' }>) {
    const { revision, settings } = this.config()
    const project = settings.projects
    if (this.saving || this.submitting.size || !project || draft.revision !== revision)
      throw Error('有操作正在提交或设置已变化，请刷新后再试')
    this.saving = true
    this.submitting.add(draft.id)
    let progress = ''
    try {
      await this.requirePreset(draft.preset)
      const { workspaces } = await this.transport.list()
      if (workspaces.some((w) => w.name === draft.projectName)) throw Error('同名工作区已存在')
      const path = makeDirectory(draft.parentDir ?? project.root, draft.projectName)
      progress = '已创建目录，工作区登记待核对'
      this.drafts.delete(draft.id)
      const workspaceId = await this.transport.register(path, draft.projectName)
      progress = '已登记工作区，助理权限待核对'
      if (
        workspaces.some((w) => w.id === workspaceId) ||
        settings.workspaces.some((w) => w.id === workspaceId)
      )
        throw Error('拒绝接管已有工作区')
      const grant = { id: workspaceId, deliver: true, read: project.read }
      await this.store.put('config', {
        kind: 'config',
        pins: this.config().pins,
        revision: revision + 1,
        settings: { ...settings, workspaces: [...settings.workspaces, grant] },
      })
      // Only a new grant was appended. Existing draft targets and authorizations are unchanged.
      for (const other of this.drafts.values()) {
        if (other.revision === revision) other.revision++
      }
      progress = '已登记并授权工作区，首个会话待核对'
      const sessionId = await this.transport.createSession(
        workspaceId,
        draft.preset,
        newSessionTitle(draft, draft.projectName),
      )
      if (draft.body) {
        progress = '工作区和会话已创建，请先核对任务和草稿，勿重复发送'
        const target = await this.target(workspaceId, sessionId)
        const task = {
          kind: 'task' as const,
          callerId: draft.callerId,
          id: draft.id,
          revision: revision + 1,
          workspaceId,
          sessionId,
          target,
          body: draft.body,
          brief: draft.brief,
          title: draft.body.slice(0, 64),
        }
        this.drafts.set(task.id, task)
        this.submitting.delete(task.id)
        const ref = await this.dispatch(task)
        return { workspaceId, sessionId, taskId: task.id, messageId: ref.messageId }
      }
      return { workspaceId, sessionId }
    } catch (error) {
      if (!progress) throw error
      throw Error(progress + '。' + String(error), { cause: error })
    } finally {
      this.submitting.delete(draft.id)
      this.saving = false
    }
  }

  private soleDraft(callerId: string) {
    const drafts = [...this.drafts.values()].filter((d) => d.callerId === callerId)
    return drafts.length === 1 ? drafts[0] : undefined
  }

  async followUp(callerId: string, turn: OwnerTurn, previous?: OwnerTurn) {
    if (this.config().settings.mode !== 'unrestricted' || !followUpCommand.test(turn.text.trim())) return
    // A short confirmation never authorizes a newly generated payload.
    turn.consumed = true
    if (!previous?.pendingDelivery || previous.consumed) return
    const draft = this.soleDraft(callerId)
    if (
      !draft ||
      draft.id !== previous.pendingDelivery ||
      (draft.kind !== 'task' && draft.kind !== 'message') ||
      !draft.sessionId
    )
      return
    const ref = await this.dispatch(draft)
    if (draft.kind === 'task') turn.taskId = draft.id
    return {
      ...ref,
      target: draft.target,
      executed: true,
      ...(draft.kind === 'task' ? { taskId: draft.id } : {}),
    }
  }

  async propose(callerId: string, input: unknown, turn?: OwnerTurn) {
    if (turn?.consumed) throw Error('本轮已执行或尝试过该操作，请先核对结果，勿重复提交')
    const request = proposal.parse(input)
    const config = this.config()
    const base = { id: randomUUID(), callerId, revision: config.revision }
    let draft: Draft
    let command: string | undefined
    let replacedId: string | undefined
    if (request.kind === 'project') {
      const project = config.settings.projects
      if (!project?.read) throw Error('请先在私人助理设置中启用新建项目')
      const text = turn?.text.trim() ?? ''
      const location = projectLocation(text, request.projectName, request.parentDir)
      command = location.command
      const preset = request.preset ?? project.preset
      await this.requirePreset(preset)
      draft = {
        ...base,
        ...request,
        preset,
        parentDir: location.parentDir,
        title: '新建项目 · ' + request.projectName,
        target: request.projectName + ' · ' + preset + ' · 允许管理',
        body: projectBody(
          command,
          request.projectName,
          text === request.body ? command : (request.body ?? ''),
        ),
      }
    } else if (request.kind === 'write' || request.kind === 'forget') {
      const note = request.noteId ? this.read(request.noteId) : undefined
      const source = request.kind === 'write' ? request.source : note!.source
      if (
        !config.settings.sources.some((s) => s.id === source && s.writable) ||
        (note && (note.source !== source || !note.path.startsWith('gw-assistant/')))
      )
        throw Error('此资料不可写')
      draft = {
        ...base,
        ...request,
        target: source,
        previous: note?.text,
        title: request.kind === 'write' ? request.title : note!.title,
        body: request.kind === 'write' ? request.body : note!.text,
      }
    } else {
      const target = await this.target(request.workspaceId, request.sessionId)
      if (config.revision !== this.config().revision) throw Error('权限已变化')
      if (request.kind === 'task') {
        const previous = request.replaceId
          ? this.drafts.get(request.replaceId)
          : [...this.drafts.values()].find(
              (d) =>
                d.kind === 'task' &&
                d.workspaceId === request.workspaceId &&
                d.callerId === callerId &&
                d.body === request.body,
            )
        if (
          request.replaceId &&
          (!previous ||
            previous.kind !== 'task' ||
            previous.callerId !== callerId ||
            previous.workspaceId !== request.workspaceId)
        )
          throw Error('原草稿不可改派，请先查任务')
        if (previous) {
          if (this.submitting.has(previous.id)) throw Error('原交办正在提交')
          replacedId = previous.id
        }
      }
      const body = deliveryBody(turn?.text ?? '', request.body)
      draft = { ...base, ...request, body, target, title: body.slice(0, 64) }
    }
    if (turn?.consumed) throw Error('本轮已执行，请核对原操作')
    if (config.revision !== this.config().revision) throw Error('权限已变化')
    const unrestricted = config.settings.mode === 'unrestricted' && turn
    const needsReview =
      unrestricted &&
      draft.kind === 'write' &&
      sensitive.test([turn.text, draft.body, draft.title, draft.previous].join('\n'))
    if (unrestricted && conflictsWithReadOnlyRequest(draft, turn.text)) {
      return {
        executed: false,
        state: 'needs_clarification',
        target: draft.target,
        notice: '交办正文可能超出用户的只读要求，未发送。请保留只读限制，去除额外操作后重拟。',
      }
    }
    if (replacedId) this.drafts.delete(replacedId)
    const delegated = unrestricted && !needsReview && allowsDelegation(draft, turn.text.trim())
    if (
      turn &&
      (delegated ||
        (config.settings.mode === 'assistant' &&
          directRequest(draft, turn.text.trim(), command) &&
          (draft.kind !== 'project' || draft.preset === config.settings.projects?.preset)))
    ) {
      if (!delegated && (draft.kind === 'task' || draft.kind === 'message')) {
        const directory = await this.directory()
        if (this.config().revision !== draft.revision) throw Error('权限已变化')
        const projects = directory.workspaces.filter((w) => w.deliver)
        const matches = directory.workspaces.filter(
          (w) => turn.text.includes(w.name) || turn.text.includes(w.id),
        )
        const scope = matches.length || !draft.sessionId ? matches : projects
        const targets = directory.sessions.filter((s) => s.workspaceId === draft.workspaceId)
        const named = targets.filter((s) => turn.text.includes(s.title) || turn.text.includes(s.id))
        const candidates = named.length ? named : targets
        if (
          scope.length !== 1 ||
          scope[0].id !== draft.workspaceId ||
          (draft.sessionId && (candidates.length !== 1 || candidates[0].id !== draft.sessionId))
        ) {
          return {
            executed: false,
            state: 'needs_clarification',
            target: draft.target,
            notice: '目标不唯一或与原话不符，未生成草稿，请先澄清收件人',
          }
        }
      }
      if (this.config().revision !== draft.revision) throw Error('权限已变化')
      if (turn.consumed) throw Error('本轮已执行，勿重复提交')
      turn.consumed = true
      if (draft.kind === 'project') {
        const created = await this.launch(draft)
        if (draft.body) turn.taskId = draft.id
        return {
          state: draft.body ? 'tracking' : 'created',
          ...created,
          executed: true,
          target: draft.target,
          notice: draft.body ? '项目和会话已创建，首项任务已投递并跟踪' : '项目和空会话已创建',
        }
      }
      this.drafts.set(draft.id, draft)
      const ref = draft.kind === 'task' || draft.kind === 'message' ? await this.dispatch(draft) : undefined
      if (draft.kind === 'task') turn.taskId = draft.id
      if (draft.kind === 'write') await this.submit(draft.id)
      return {
        ...ref,
        state: draft.kind === 'task' ? 'tracking' : draft.kind === 'message' ? 'sent' : 'saved',
        ...(draft.kind === 'task' ? { taskId: draft.id } : {}),
        target: draft.target,
        executed: true,
        notice:
          draft.kind === 'write'
            ? '记忆已保存，可用搜索工具核对'
            : draft.kind === 'task'
              ? '已投递并跟踪，请查任务核对结果'
              : '已提交单次消息，尚未核对回复',
      }
    }
    this.drafts.set(draft.id, draft)
    const canFollowUp =
      config.settings.mode === 'unrestricted' &&
      turn &&
      (draft.kind === 'task' || draft.kind === 'message') &&
      draft.sessionId &&
      this.soleDraft(callerId) === draft &&
      turn.text.includes(draft.body)
    if (canFollowUp) turn.pendingDelivery = draft.id
    return {
      id: draft.id,
      executed: false,
      state: 'pending_confirmation',
      target: draft.target,
      notice: canFollowUp
        ? '仅生成草稿。说明目标和原文，用户下一轮可说「直接帮我问」或在任务页确认。'
        : needsReview
          ? '仅生成草稿。涉及敏感记忆，请在「任务」页核对后确认写入。'
          : '仅生成草稿。请用户打开私人助理的「任务」页核对目标和内容后确认。',
    }
  }

  async dismiss(key: string) {
    if (this.submitting.has(key)) throw Error('正在提交，请先核对处理结果')
    this.drafts.delete(key)
    return this.snapshot()
  }

  async submit(key: string) {
    const draft = this.drafts.get(key)
    if (!draft) throw Error('草稿已失效，请刷新')
    if (draft.kind === 'project') {
      await this.launch(draft)
      return this.snapshot()
    }
    if (draft.kind === 'write' || draft.kind === 'forget') {
      const { settings, revision } = this.config()
      if (draft.revision !== revision || (draft.noteId && this.read(draft.noteId).text !== draft.previous))
        throw Error('资料已变化，请重新提出')
      if (draft.kind === 'write')
        this.memory.write(settings.sources, draft.source, draft.title, draft.body, draft.noteId)
      else this.memory.forget(settings.sources, draft.noteId)
      this.drafts.delete(key)
      return this.snapshot()
    }
    await this.dispatch(draft)
    return this.snapshot()
  }

  private async dispatch(draft: Extract<Draft, { kind: 'message' | 'task' }>, unchanged?: () => boolean) {
    const key = draft.id
    const { workspaceId, sessionId, callerId, body } = draft
    const target = await this.target(workspaceId, sessionId)
    if (target !== draft.target || this.config().revision !== draft.revision || !this.drafts.has(key))
      throw Error('授权或目标已变化，请重新提出')
    if (this.submitting.has(key)) throw Error('正在提交，请勿重复确认')
    if (this.dispatching.has(workspaceId)) {
      this.drafts.delete(key)
      throw Error('该工作区正在投递，本次冲突请求已作废，请先核对任务清单')
    }
    this.dispatching.add(workspaceId)
    this.submitting.add(key)
    const track = draft.kind === 'task'
    const beforeSend = async (ref: { sessionId: string; messageId: string }) => {
      if (track)
        await this.store.put(key, {
          kind: 'task',
          id: key,
          callerId,
          workspaceId,
          ...ref,
          title: draft.title,
          brief: draft.brief?.trim().slice(0, 120),
          aiPending: this.config().settings.autoSummary === true,
          status: 'pending',
          detail: '已登记，等待投递回执',
          updatedAt: Date.now(),
        })
      if (this.config().revision !== draft.revision) throw Error('授权已变化，未发送')
    }
    const onDispatch = () => {
      if (unchanged && !unchanged()) throw Error('执行现场已变化，未追加总结请求')
      if (this.config().revision !== draft.revision) throw Error('授权已变化，未发送')
      // The point of no automatic retry. A lost reply after this point needs reconciliation.
      this.drafts.delete(key)
    }
    const message =
      track && !/[只仅]需?回复/.test(body) && !shortReply.test(body)
        ? body +
          '\n取得阶段结果或遇到阻塞时，首行用一句话说明进展。同一操作反复返回相同结果时停止重复并说明原因。结束时给出结论、未完成项，另起一行写「依据：」并附实际结果或可核对的产物。只在本会话回复，系统负责通知发起人。'
        : body
    try {
      if (track && (await this.directory()).sessions.some((s) => s.workspaceId === workspaceId && s.busy))
        throw Error('该工作区有普通会话正忙，请待其结束后再交办')
      const active = (await this.tasks()).find((t) => t.workspaceId === workspaceId && !finished(t.status))
      if (active) throw Error('工作区已有未结束或待核对任务，请先查看原任务 ' + active.id)
      if (this.config().revision !== draft.revision || !this.drafts.has(key))
        throw Error('授权已变化，未发送')
      const ref = await this.transport.send({
        callerId,
        workspaceId,
        sessionId,
        title: sessionId ? draft.title : newSessionTitle(draft),
        message,
        beforeSend,
        onDispatch,
      })
      this.drafts.delete(key)
      return ref
    } catch (error) {
      // Delivery calls onDispatch after its last busy/ownership check, immediately before enqueue.
      if (this.drafts.has(key) && track && this.store.get(key)) await this.store.delete(key)
      throw error
    } finally {
      this.dispatching.delete(workspaceId)
      this.submitting.delete(key)
    }
  }

  // A panel refresh and a tool call may observe the same task at the same time.
  private writes = Promise.resolve()
  private changeTask(key: string, edit: (current: Task) => Task) {
    const work = this.writes.then(async () => {
      const current = this.store.get(key)
      if (current?.kind !== 'task') throw Error('任务已移除')
      const next = edit(current)
      if (next !== current) await this.store.put(key, next)
      return next
    })
    this.writes = work.then(
      () => {},
      () => {},
    )
    return work
  }

  private canAccess(task: Task, requireRead = false) {
    return (
      this.config().settings.workspaces.some(
        (w) => w.id === task.workspaceId && (w.read || (!requireRead && w.deliver)),
      ) && this.transport.contains(task.workspaceId, task.sessionId)
    )
  }

  reports(callerId: string) {
    const { settings } = this.config()
    const reports = []
    for (const [, row] of this.store.entries()) {
      if (row.kind !== 'task' || !row.receipt || row.callerId !== callerId) continue
      if (!this.canAccess(row, true)) continue
      reports.push({
        taskId: row.id,
        ai: row.ai,
        ...receiptFlags(row, settings.autoHide),
        archiveOnRead:
          (row.status === 'completed' && row.hidden !== false) || (row.status === 'review' && !!row.answered),
        sessionId: row.sessionId,
        title: row.title,
        status: row.status,
        summary: row.warning || summary(row),
        receipt: row.receipt,
        updatedAt: row.updatedAt,
      })
    }
    return reports.sort((a, b) => b.updatedAt - a.updatedAt)
  }
  async ack(request: unknown) {
    const { taskId, receipt } = z.object({ taskId: id, receipt: revision }).parse(request)
    await this.changeTask(taskId, (row) => {
      if (!this.canAccess(row, true)) throw Error('目标已不可见')
      if (row.receipt !== receipt || row.seen === receipt) return row
      return archiveReadResult({ ...row, seen: receipt })
    })
    return true
  }
  watching(sessionId?: string) {
    for (const [, row] of this.store.entries()) {
      if (
        row.kind === 'task' &&
        (!finished(row.status) ||
          row.chatPending ||
          (row.status !== 'closed' && row.aiPending && row.receipt)) &&
        (!sessionId || sessionId === row.sessionId) &&
        this.canAccess(row)
      )
        return true
    }
    return false
  }
  private checking = new Map<string, Promise<Observed>>()
  private async reconcile(row: Task, revision: number): Promise<Observed> {
    if (finished(row.status)) return row
    const readProgress = this.config().settings.workspaces.some((w) => w.id === row.workspaceId && w.read)
    let result
    try {
      result = await this.transport.inspect(row.sessionId, row.messageId, readProgress)
    } catch {
      return { ...row, syncError: '无法读取目标会话，显示上次状态。请稍后刷新。' }
    }
    const { progress, ...update } = result
    if (this.config().revision !== revision || !this.transport.contains(row.workspaceId, row.sessionId))
      return row
    const live = ['running', 'blocked'].includes(update.status)
      ? await this.observation(row.sessionId, row.workspaceId, row.messageId)
      : undefined
    if (live) {
      const guard = this.guards.get(row.id)
      live.auto = !!guard?.auto
      if (live.alert && guard?.muted === live.repeatStart) live.alert = false
    }
    const warning = live?.alert ? live.activity : undefined
    const repeat = live?.alert ? live.repeatStart : undefined
    let task = row
    if (
      row.detail !== update.detail ||
      row.status !== update.status ||
      row.repeat !== repeat ||
      row.answered !== update.answered
    ) {
      task = await this.changeTask(row.id, (current) => {
        if (
          finished(current.status) ||
          this.config().revision !== revision ||
          !this.transport.contains(row.workspaceId, row.sessionId)
        )
          return current
        // A pre-upgrade review may already be read. Enrich it without a new receipt.
        if (
          current.status === 'review' &&
          update.answered &&
          current.detail === update.detail &&
          current.receipt
        ) {
          const enriched = { ...current, answered: true as const, chatPending: true }
          return current.seen === current.receipt ? archiveReadResult(enriched) : enriched
        }
        const notify =
          readProgress &&
          (warning || ['completed', 'cancelled', 'failed', 'review', 'blocked'].includes(update.status))
        const receipt = notify ? (current.receipt ?? 0) + 1 : current.receipt
        return {
          ...current,
          ...update,
          answered: update.answered,
          chatPending: Boolean(notify && (update.answered || finished(update.status))),
          ai: undefined,
          receipt,
          seen: notify ? current.seen : receipt,
          warning,
          repeat,
          updatedAt: Date.now(),
        }
      })
    }
    return { ...task, live, ...(progress ? { detail: progress } : {}) }
  }
  async tasks() {
    const result: Observed[] = []
    const { revision, settings } = this.config()
    for (const [key, row] of this.store.entries()) {
      if (
        row.kind !== 'task' ||
        this.submitting.has(key) ||
        !settings.workspaces.some((w) => w.id === row.workspaceId && (w.read || w.deliver)) ||
        !this.transport.contains(row.workspaceId, row.sessionId)
      )
        continue
      if (revision !== this.config().revision) return []
      let check = this.checking.get(key)
      if (!check) {
        check = this.reconcile(row, revision).finally(() => this.checking.delete(key))
        this.checking.set(key, check)
      }
      result.push(await check)
    }
    if (revision !== this.config().revision) return []
    // A read/close on another client can finish while other sessions are being checked.
    // Keep transient progress only for the same execution state and receipt.
    return result
      .flatMap((sample): Observed[] => {
        const row = this.store.get(sample.id)
        if (row?.kind !== 'task' || !this.transport.contains(row.workspaceId, row.sessionId)) return []
        if (sample.status !== row.status || sample.receipt !== row.receipt) return [row]
        return [{ ...sample, ...row, detail: sample.detail }]
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async taskHistory() {
    const tasks = await this.tasks()
    const { autoHide } = this.config().settings
    return tasks.map(({ chatPending, aiPending, ...task }) => ({ ...task, ...receiptFlags(task, autoHide) }))
  }

  async closeReview(key: string, receipt: number | undefined) {
    const row = (await this.tasks()).find((t) => t.id === key)
    if (
      row?.status !== 'review' ||
      (await this.directory()).sessions.find((s) => s.id === row.sessionId)?.busy !== false
    )
      throw Error('仅可结束空闲会话中待核对的任务')
    await this.changeTask(key, (current) => {
      if (current.status !== 'review' || current.receipt !== receipt)
        throw Error('任务已变化，请刷新并核对最新回执')
      if (!this.canAccess(current)) throw Error('目标已不可见')
      return { ...endTracking(current), updatedAt: Date.now() }
    })
    return this.snapshot()
  }

  async setHidden(request: unknown) {
    const { taskId, hidden } = z.object({ taskId: id, hidden: z.boolean() }).parse(request)
    const task = (await this.tasks()).find((t) => t.id === taskId)
    if (!task || !finished(task.status)) throw Error('只能整理已结束的可见任务')
    await this.changeTask(taskId, (current) => {
      if (!this.canAccess(current)) throw Error('目标已不可见')
      return { ...current, hidden }
    })
    return this.snapshot()
  }

  home() {
    return this.config().settings.main
  }

  async pin(request: unknown) {
    const { pinned, ...target } = pinSchema.extend({ pinned: z.boolean() }).parse(request)
    if (this.saving) throw Error('设置正在保存，请稍后再试')
    this.saving = true
    try {
      const current = this.config()
      const { rows, verify, check } = await this.scope(target.workspaceId)
      check()
      if (target.sessionId) {
        const session = rows.find((s) => s.id === target.sessionId)
        if (!session) throw Error('会话不可见')
        verify(session)
      }
      const pins = (current.pins ?? []).filter(
        (p) => p.workspaceId !== target.workspaceId || p.sessionId !== target.sessionId,
      )
      if (pinned) pins.push(target)
      // Watching changes neither grants nor the validity of existing drafts.
      await this.store.put('config', { ...current, kind: 'config', pins })
    } finally {
      this.saving = false
    }
    return this.snapshot()
  }

  async monitor(compact = false, callerId = this.home()) {
    const { rows, workspaces, verify, check } = await this.scope()
    const { settings, pins = [] } = this.config()
    const focus = []
    const watched = new Set(pins.map((p) => p.sessionId).filter(Boolean))
    const inspected = []
    rows.sort((a, b) => Number(b.busy) - Number(a.busy) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    for (const pin of compact ? [] : pins) {
      const workspace = workspaces.find((w) => w.id === pin.workspaceId)
      if (!workspace) continue
      const group = rows.filter((s) => s.workspaceId === pin.workspaceId)
      const row = pin.sessionId ? group.find((s) => s.id === pin.sessionId) : group[0]
      if (!row && pin.sessionId) continue
      const combined = !pin.sessionId && row && watched.has(row.id)
      if (
        pin.sessionId &&
        pins.some((p) => !p.sessionId && p.workspaceId === pin.workspaceId) &&
        group[0]?.id === pin.sessionId
      )
        continue
      if (row) {
        verify(row)
        inspected.push(row)
      }
      const status = row?.read ? await this.transport.status(row.id) : undefined
      const step = status?.todos?.find((t: { status: string }) => t.status === 'in_progress')
      const user = status?.instructions.at(-1)
      const relay = status?.lastRelay
      const latest = !user || (relay && relay.seq > user.seq) ? relay : user
      const reply = status?.lastReply
      const update = reply && (!latest || reply.seq > latest.seq) ? reply.text : undefined
      focus.push({
        ...pin,
        combined,
        name: workspace.name,
        title: row?.title,
        target: row?.id,
        busy: status?.running ?? row?.busy,
        waiting: Boolean(status?.pending.length),
        running: group.filter((s) => s.busy).length,
        total: group.length,
        goal: (status?.goal?.objective || latest?.text)?.slice(0, 160),
        update: (step?.content || update)?.slice(0, 160),
      })
    }
    const tasks = (await this.tasks())
      .map((t) => ({
        id: t.id,
        title: t.title,
        sessionId: t.sessionId,
        status: t.status,
        workspace: workspaces.find((w) => w.id === t.workspaceId)?.name,
        live: t.live,
        summary: t.syncError ?? summary(t),
        hideAt: hideAt(t, settings.autoHide),
      }))
      .filter((t) => t.hideAt === undefined || t.hideAt > Date.now())
    check()
    inspected.forEach(verify)
    const results = this.reports(callerId)
    // Chat records contain no copy of the target's reply. Only resolve visible final receipts.
    const messages = Object.fromEntries(
      results.flatMap((report) => {
        const task = this.store.get(report.taskId)
        if (task?.kind !== 'task' || (!task.answered && !finished(task.status))) return []
        return [
          [
            task.id,
            {
              ...report,
              text: resultText(task.detail),
              workspace: workspaces.find((w) => w.id === task.workspaceId)?.name,
            },
          ] as const,
        ]
      }),
    )
    return {
      callerId,
      main: settings.main,
      focus,
      tasks,
      messages,
      reports: results.filter((r) => r.unread),
      drafts: this.drafts.size,
    }
  }

  private briefVisible(record: Briefing) {
    const { workspaces: grants, autoHide } = this.config().settings
    return record.sources.every((s) => {
      const task = this.store.get(s.taskId)
      return (
        task?.kind === 'task' &&
        !receiptFlags(task, autoHide).hidden &&
        task.workspaceId === s.workspaceId &&
        task.sessionId === s.sessionId &&
        grants.some((g) => g.id === s.workspaceId && g.read) &&
        this.transport.contains(s.workspaceId, s.sessionId)
      )
    })
  }
  private cachedBrief() {
    const record = this.store.get('briefing')
    if (record?.kind === 'briefing' && this.briefVisible(record)) return record
  }
  private building = false
  private attempted = ''
  async updateBrief(now?: Date) {
    const { settings, revision } = this.config()
    if (now && (!settings.briefing || !due(settings.briefing, now))) return
    if (this.building) {
      if (now) return
      throw Error('简报正在生成')
    }
    this.building = true
    try {
      const tasks = (await this.tasks())
        .filter(
          (t) =>
            settings.workspaces.some((w) => w.id === t.workspaceId && w.read) &&
            !receiptFlags(t, settings.autoHide).hidden,
        )
        .slice(0, 24)
      if (this.config().revision !== revision) throw Error('权限已变化，请重新生成')
      if (!tasks.length) {
        this.attempted = ''
        if (this.store.get('briefing')) await this.store.delete('briefing')
        if (now) return
        throw Error('暂无允许阅读的可见任务')
      }
      const facts = JSON.stringify(
        tasks.map((t) => ({
          title: (t.brief || t.title).slice(0, 96),
          status: t.status,
          progress: summary(t),
        })),
      )
      const digest = fingerprint(facts)
      const cached = this.cachedBrief()
      if (
        now &&
        (cached?.digest === digest || (settings.briefing?.mode === 'changes' && this.attempted === digest))
      )
        return
      if (!this.generate) throw Error('简报模型未配置')
      const record: Briefing = {
        kind: 'briefing',
        digest,
        text: '',
        at: 0,
        failed: false,
        sources: tasks.map(({ id: taskId, workspaceId, sessionId }) => ({ taskId, workspaceId, sessionId })),
      }
      if (!this.briefVisible(record)) throw Error('项目已变化')
      this.attempted = digest
      try {
        const text = (await this.generate(facts)).trim()
        if (!text) throw Error('模型没有返回简报')
        if (this.config().revision !== revision || !this.briefVisible(record))
          throw Error('项目已变化，请重新生成')
        await this.store.put('briefing', { ...record, text: text.slice(0, 480), at: Date.now() })
      } catch (e) {
        if (this.config().revision === revision && this.briefVisible(record)) {
          await this.store.put('briefing', { ...(cached ?? { ...record, digest: '' }), failed: true })
        }
        throw e
      }
    } finally {
      this.building = false
    }
  }

  async snapshot() {
    const directory = await this.transport.list()
    const presets = await this.transport.presets()
    const tasks = await this.tasks()
    const { settings, revision } = this.config()
    const { root, memory } = personalPaths()
    const personalDefaults = {
      projects: { root, preset: presets.some((p) => p.id === 'standard') ? 'standard' : '', read: true },
      memory: lstatSync(memory, { throwIfNoEntry: false })
        ? undefined
        : { id: '助理笔记', path: memory, writable: true },
    }
    const cached = this.cachedBrief()
    return {
      ...directory,
      briefing: cached ? { text: cached.text, at: cached.at, failed: cached.failed } : undefined,
      pins: this.config().pins ?? [],
      personalDefaults,
      presets,
      settings,
      revision,
      tasks: tasks.map((t) => ({
        ...t,
        summary: t.syncError ?? summary(t),
        canHide: finished(t.status),
        hideAt: hideAt(t, settings.autoHide),
      })),
      drafts: [...this.drafts.values()],
    }
  }
}

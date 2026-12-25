import {
  patrolSettings,
  patrolRecord,
  scheduled,
  selected,
  eligible,
  quiet,
  urgent,
  day,
  onHold,
  extract,
  evaluate,
  type PatrolRecord,
  type Item,
} from './patrol.ts'
import {
  confirmsSessionPlan,
  sessionInstruction,
  sessionIntent,
  sessionPreview,
} from './session-intent.ts'
import { sessionRequest, type SessionChecks, type SessionPlan } from './lifecycle.ts'
import { followDefaults } from './follow-defaults.ts'
import {
  readBudget,
  taskBudget,
  questionLimit,
  noFollow,
  followLimits,
  followState,
  startFollow,
  stopReason,
  evidenceQuestion,
} from './follow.ts'
import {
  exactObjective,
  goalInstruction,
  explicitGoal,
  goalRequest,
  goalTracking,
  goalProgress,
  type GoalRead,
} from './goals.ts'
import { selectImages, type ImageRef } from './images.ts'
import {
  reportMode,
  taskReportMode,
  reportTime,
  digest,
  quietHours,
  quietUntil,
  reminderTime,
  needsDecision,
  preference,
  withoutQuietRequest,
  conclusion,
} from './reporting.ts'
import type { SessionId } from '@deepseek-ai/dsh-session'
import {
  scheduleProposal,
  feedbackMode,
  resolveWhen,
  sameTiming,
  timingOf,
  scheduleInstruction,
  zone,
  editPlan,
  planRule,
  editInstruction,
  type PlanEdit,
} from './schedule.ts'
import { cadence, briefingRecord, due, fingerprint, type Briefing, type Generate } from './briefing.ts'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { isAbsolute, join, sep } from 'node:path'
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
import { directoryState, type Delivery } from './delivery.ts'
import {
  category,
  recordDir,
  records,
  writeRecord,
  forgetRecord,
  matchRecords,
  type Entry,
  type RecordNote,
  type Memory,
  type Note,
} from './memory.ts'

const id = z.string().trim().min(1)
const pinSchema = z.object({ workspaceId: id, sessionId: id.optional() })
const settingsSchema = z.object({
  main: z.string(),
  followUp: followLimits.optional(),
  briefing: cadence.optional(),
  patrol: patrolSettings.optional(),
  groups: z.array(z.object({ name: id.max(60), members: z.array(pinSchema) })).optional(),
  reportMode: reportMode.optional(),
  quietHours: quietHours.optional(),
  digest: digest.optional(),
  reportDelay: z.number().int().min(0).max(300).optional(),
  autoSummary: z.boolean().optional(),
  parallelSessions: z.boolean().optional(),
  scheduleMemory: z.boolean().optional(),
  scheduleTime: z
    .string()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  autoHide: z.enum(['now', 'hour', 'day', 'never']).optional(),
  projects: projectsSchema.optional(),
  mode: z.enum(['confirm', 'assistant', 'unrestricted']).optional(),
  sources: z.array(z.object({ id, path: id, writable: z.boolean() })),
  workspaces: z.array(
    z.object({ id, deliver: z.boolean(), read: z.boolean().optional(), continuous: z.boolean().optional() }),
  ),
})
const revision = z.number().int().nonnegative()
const dimensions = z.object({ width: z.number().int().positive(), height: z.number().int().positive() })
// Only the host admits these references. Tool arguments cannot supply IDs or paths.
const imageSchema = dimensions.extend({
  attachmentId: z
    .string()
    .min(1)
    .transform((id) => id as ImageRef['attachmentId']),
  mediaType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']),
  bytes: z.number().int().positive(),
  name: z.string().optional(),
  originalDimensions: dimensions.optional(),
})

const deliveryProposal = z.object({
  kind: z.enum(['message', 'task']),
  workspaceId: id,
  sessionId: z.string(),
  body: id.max(6000),
  replaceId: id.optional(),
  brief: z.string().optional(),
})
export const recordSchema = z.discriminatedUnion('kind', [
  briefingRecord,
  patrolRecord,
  z.object({
    kind: z.literal('deliveryDraft'),
    draft: deliveryProposal.extend({
      budget: taskBudget.optional(),
      noFollow: z.literal(true).optional(),
      images: z.array(imageSchema).optional(),
      id,
      callerId: id,
      target: id,
      title: z.string(),
      reportMode: taskReportMode.optional(),
    }),
  }),
  z.object({
    kind: z.literal('automation'),
    id,
    workspaceId: id,
    callerId: id,
    feedback: feedbackMode.optional(),
  }),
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
    goal: goalTracking.optional(),
    nudgeAllowed: z.boolean().optional(),
    nudge: z.enum(['attempted', 'queued']).optional(),
    waitingSince: z.number().optional(),
    follow: followState.optional(),
    title: id,
    status: id,
    detail: z.string(),
    updatedAt: z.number(),
    hidden: z.boolean().optional(),
    aiPending: z.boolean().optional(),
    answered: z.literal(true).optional(),
    ended: z.literal(true).optional(),
    previousTaskId: id.optional(),
    chatPending: z.boolean().optional(),
    reportMode: taskReportMode.optional(),
    wake: z.object({ id, after: revision }).optional(),
    reportStatus: z.enum(['spoken', 'fallback']).optional(),
    retryCount: revision.optional(),
    reportAt: z.number().optional(),
    feedback: feedbackMode.optional(),
    ai: z.string().optional(),
    receipt: revision.optional(),
    seen: revision.optional(),
    quiet: z.boolean().optional(),
    warning: z.string().optional(),
    repeat: revision.optional(),
    brief: z.string().optional(),
  }),
])
type Row = z.infer<typeof recordSchema>
type Task = Extract<Row, { kind: 'task' }>
type Observed = Task & {
  evidence?: string
  syncError?: string
  live?: Awaited<ReturnType<Assistant['observation']>>
}
type Store = {
  delete(key: string): Promise<boolean>
  get(key: string): Row | undefined
  put(key: string, value: Row): Promise<void>
  entries(): Iterable<[string, Row]>
}
type Transport = Partial<Pick<Delivery, 'scheduler'>> &
  Pick<
    Delivery,
    | 'goal'
    | 'goalWait'
    | 'goalStall'
    | 'afterStop'
    | 'live'
    | 'control'
    | 'list'
    | 'send'
    | 'postResult'
    | 'prepareReport'
    | 'reportOutcome'
    | 'inspect'
    | 'archive'
    | 'sessionQueue'
    | 'removeQueued'
    | 'idleForReview'
    | 'contains'
    | 'status'
    | 'history'
    | 'presets'
    | 'register'
    | 'workspaceOf'
    | 'workspaceExists'
    | 'workspacePath'
    | 'createSession'
  >
const proposal = z.discriminatedUnion('kind', [
  scheduleProposal,
  deliveryProposal.extend({ imageNumbers: z.string().optional() }),
  z.object({
    kind: z.literal('write'),
    category: category.optional(),
    workspaceId: id.optional(),
    sessionId: z.string().optional(),
    group: id.optional(),
    source: id,
    title: id.max(128),
    body: id.max(6000),
    noteId: id.optional(),
  }),
  z.object({
    kind: z.literal('project'),
    imageNumbers: z.string().optional(),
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
  images?: ImageRef[]
  budget?: z.infer<typeof taskBudget>
  noFollow?: true
  reportMode?: Task['reportMode']
  edit?: PlanEdit
  previousTitle?: string
  previous?: string
  entry?: Entry
  previousEntry?: Entry
}
type Target = { sessionId: string; start: number; inputId: string }
const sameTarget = (a: Target, b: Target) =>
  a.sessionId === b.sessionId && a.start === b.start && a.inputId === b.inputId
type DeliverySlot = {
  workspaceId: string
  sessionId: string
  createdId?: string
  taskId?: string
  blockedBy?: string
}
export type OwnerTurn = {
  sessions?: SessionChecks
  previousSessions?: SessionChecks
  sessionPlan?: SessionPlan
  confirmedSessions?: SessionPlan
  goals?: Map<string, GoalRead>
  images?: ImageRef[]
  targets?: Target[]
  taskId?: string
  text: string
  consumed?: boolean
  deliveryCount?: number
  deliveries?: DeliverySlot[]
  controls?: DeliverySlot[]
  board?: { revision: number; rows: Map<string, Observed> }
  pendingDelivery?: string
}
const supplemental = /补充|追加|再加|再让|再帮|顺便|我更希望|改为重点|重点分析|还要|也要|再分析/
const stopIntent = /暂停|停掉|停了|停下|停止|中断|打断|终止/
const controlQuestion =
  /[?？]|吗[。！!]*$|能否|能不能|可不可以|是否|为什么|怎么|如何|如果|假如|比如|示例|先别|不要|别停|别暂停|不用|暂不|先不|只问|起草|草稿|不需要|不允许|不想|不必|不希望|不准|不得|不能|不暂停|别中断|别打断|别终止|不停止|不打断|不终止/
// A restriction inside a literal supplement belongs to the recipient.
function appendInstruction(text: string) {
  return /^(.*?补充要求)[：:]\s*(.+)$/su.exec(text)
}
function unclearAppend(text: string) {
  const literal = appendInstruction(text)
  return controlQuestion.test(literal?.[1] ?? text) || /[?？]$/.test(text.trim())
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
  // A delivery is already scoped to an owner turn and an authorized destination.
  // Only withhold it for a draft, a routing question or an explicit hold on sending.
  if (draft.kind === 'message' || draft.kind === 'task') {
    const draftOnly =
      /^(?:请)?(?:草稿|起草)|(?:先|只|仅)(?:帮我)?(?:起草|拟稿|写草稿|生成草稿|确认)|draft only/iu
    const hold =
      /(?:不要|不得|不用|不必|不需要|暂不|先不|不|(?<!分)别)(?:直接|马上|现在|再)?(?:给[^，,。！？?!\s]{1,20})?(?:发(?:送|给|出|任务|消息|任何|$|[，,。！？?!\s])|交办|投递|派发|下发|执行(?:任务|$|[，,。！？?!\s]))|(?:do not|don't) (?:send|dispatch)/iu
    const consult = /^(?:请)?别记下来|[仅只](?:讨论|咨询)|你会怎么|发给哪(?:个)?会话/u
    return !draftOnly.test(instruction) && !hold.test(instruction) && !consult.test(instruction)
  }
  return !/起草|草稿|先确认|不要|不得|不用|不必|不需要|不发送|不交办|(?<!分)别发|(?<!分)别交办|别建|别记|别动|暂不|先不|先别|只说|只问问|假设|如果|会怎么|发给哪|怎么做[？?]|[仅只](讨论|咨询)|不执行|别执行|do not|don't|draft only/i.test(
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
  if (!line || line.startsWith('@/') || sensitive.test(line)) return fallback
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
  const line = conclusion(text)
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*|\x60/g, '')
    .trim()
  return line.length > 88 ? line.slice(0, 87) + '…' : line
}

function finished(status: string) {
  return ['failed', 'completed', 'partial', 'cancelled', 'closed'].includes(status)
}
// Reading a returned answer ends tracking. It does not certify the work.
function endTracking(row: Task): Task {
  return {
    ...row,
    status: 'closed',
    hidden: true,
    seen: row.receipt,
    aiPending: false,
    chatPending: row.reportMode === 'card' || !row.reportMode ? row.chatPending : false,
    wake: undefined,
  }
}
function archiveReadResult(row: Task): Task {
  // hideAt applies read status to completed tasks, unless explicitly restored.
  return row.status === 'review' && row.answered ? endTracking(row) : row
}
function acknowledge(row: Task): Task {
  if (!row.receipt || row.seen === row.receipt) return row
  const cancel = row.reportMode && row.reportMode !== 'card'
  return archiveReadResult({
    ...row,
    seen: row.receipt,
    ...(cancel ? { chatPending: false, wake: undefined } : {}),
  })
}
function reportProgress(t: Task, hours: z.infer<typeof quietHours> | undefined) {
  if (t.reportStatus) return
  if (t.wake) return { reportProgress: 'waiting' as const }
  if (t.chatPending && t.reportMode && t.reportMode !== 'card')
    return { reportProgress: 'queued' as const, remindAt: reminderTime(t, hours) }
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
    unread: !!task.receipt && !task.quiet && task.seen !== task.receipt,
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
    const {
      settings,
      revision: expected,
      keepSchedules,
    } = z.object({ settings: settingsSchema, revision, keepSchedules: z.boolean().optional() }).parse(request)
    const current = this.config()
    if (this.scheduling || this.saving || current.revision !== expected)
      throw Error('设置已变化，请刷新后再试')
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
        if (s.path.endsWith(sep + recordDir))
          throw Error('交接记录目录不能作为普通资料源，请选择上层记忆目录')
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
      if (!keepSchedules) await this.pauseRemoved(settings.workspaces)
      await this.store.put('config', { kind: 'config', settings, revision: expected + 1, pins })
      await this.prunePatrol()
      // Re-granting access must not replay results queued under a revoked grant.
      for (const [, task] of this.store.entries()) {
        if (task.kind !== 'task') continue
        const clearReports = (task.wake || task.chatPending || task.aiPending) && !this.canAccess(task, true)
        const stopFollow =
          task.follow &&
          !task.ended &&
          !finished(task.status) &&
          (!this.canFollow(task) || settings.followUp?.questions === 0)
        if (clearReports || stopFollow)
          await this.changeTask(task.id, (row) => ({
            ...row,
            ...(clearReports && { chatPending: false, aiPending: false, wake: undefined }),
            ...(stopFollow && row.follow && { follow: { ...row.follow, stopped: '跟进权限或设置已关闭' } }),
          }))
      }
      this.attempted = ''
      if (!this.cachedBrief() && this.store.get('briefing')) await this.store.delete('briefing')
      this.guards.clear()
      this.transient.clear()
      for (const [key, row] of this.store.entries()) {
        if (row.kind !== 'deliveryDraft') continue
        const { workspaceId, sessionId } = row.draft
        if (
          !settings.workspaces.some((w) => w.id === workspaceId && w.deliver) ||
          !visible({ workspaceId, sessionId })
        )
          await this.store.delete(key)
      }
    } finally {
      this.saving = false
    }
    return this.snapshot()
  }

  private visibleEntry(entry: Entry) {
    const { settings } = this.config()
    return (
      entry.category !== 'project' ||
      entry.members.every(
        ({ workspaceId, sessionId }) =>
          settings.workspaces.some((w) => w.id === workspaceId && w.read) &&
          (sessionId
            ? this.transport.contains(workspaceId, sessionId)
            : this.transport.workspaceExists(workspaceId)),
      )
    )
  }

  private recordNotes() {
    return records(this.config().settings.sources).filter((n) => this.visibleEntry(n.entry))
  }
  search(query: string) {
    const found = matchRecords(this.recordNotes(), query)
    const general = this.memory.search(this.config().settings.sources, query)
    return [...found.slice(0, 5), ...general]
  }
  read(noteId: string): Note {
    if (noteId.startsWith('record:')) {
      const note = this.recordNotes().find((n) => n.id === noteId)
      if (!note) throw Error('记忆不存在或无权访问')
      return note
    }
    return this.memory.read(this.config().settings.sources, noteId)
  }
  cite({ id, source, title, text, entry }: Note) {
    return { id, source, title, citation: source + '《' + title + '》', text, ...entry }
  }

  private handoff(query: string, entries: RecordNote[]) {
    const projects = entries.filter((n) => n.entry.category === 'project')
    const named = projects.filter((n) => query.toLowerCase().includes(n.title.toLowerCase()))
    const resume =
      /^(?:请|帮我|我们)?(?:继续|接着)(?:做|推进)?(?:(?:上次|之前|刚才|昨天)(?:的|那个)?)?(?:项目|任务|工作)?[吧。！!？? ]*$/
    if (!named.length && !resume.test(query.trim().split(/[。！？!?]/u, 1)[0])) return
    const candidates = named.length ? named : projects
    if (!candidates.length) return
    if (candidates.length > 1)
      return { clarify: true, candidates: candidates.slice(0, 8).map(({ title, id }) => ({ title, id })) }
    const selected = candidates[0]
    const matches = (item: { workspaceId: string; sessionId?: string }, task: Task) =>
      item.workspaceId === task.workspaceId && (!item.sessionId || item.sessionId === task.sessionId)
    const pins = this.config().pins ?? []
    const tasks: Task[] = []
    for (const [, row] of this.store.entries()) {
      if (row.kind !== 'task' || !pins.some((p) => matches(p, row)) || !this.canAccess(row, true)) continue
      const owners = projects.filter(
        (n) => n.entry.category === 'project' && n.entry.members.some((m) => matches(m, row)),
      )
      if (owners.length === 1 && owners[0] === selected) tasks.push(row)
    }
    return {
      project: this.cite(selected),
      tasks: tasks
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 3)
        .map((t) => ({
          id: t.id,
          sessionId: t.sessionId,
          status: t.status,
          updatedAt: t.updatedAt,
          title: t.title,
          progress: summary(t),
        })),
    }
  }

  context(query: string) {
    const { sources, main, mode, projects } = this.config().settings
    const entries = this.recordNotes()
    const handoff = this.handoff(query, entries)
    const profilePart = (kind: 'fact' | 'inference', limit: number) =>
      entries
        .filter((n) => n.entry.category === kind)
        .slice(0, limit)
        .map((n) => this.cite({ ...n, text: n.text.slice(0, 320) }))
    const profile = { facts: profilePart('fact', 5), inferences: profilePart('inference', 3) }
    const core = this.memory.search(sources, '').filter((n) => /^(USER|MEMORY)\.md$/i.test(n.path))
    const matches = query ? this.memory.search(sources, query.slice(0, 250)) : []
    const notes = [...new Map([...core, ...matches].map((n) => [n.id, n])).values()].slice(0, 5)
    return JSON.stringify({
      main,
      mode: mode ?? 'confirm',
      handoff,
      ...(profile.facts.length || profile.inferences.length ? { profile } : {}),
      newProjects: projects?.read ? { preset: projects.preset, read: projects.read } : false,
      sources: sources.map(({ id, writable }) => ({ id, writable })),
      notes: notes.map((n) => this.cite(n)),
    })
  }

  private dispatchScope(workspaceId: string, sessionId: string) {
    const parallel = this.config().settings.parallelSessions === true
    const overlaps = (row: { workspaceId: string; sessionId: string }) =>
      row.workspaceId === workspaceId && (!parallel || row.sessionId === sessionId)
    return {
      lock: JSON.stringify([workspaceId, parallel ? sessionId : '']),
      busy: (row: { workspaceId: string; id: string; busy: boolean }) =>
        row.busy && overlaps({ workspaceId: row.workspaceId, sessionId: row.id }),
      active: (row: Task) => overlaps(row) && !row.ended && !finished(row.status),
    }
  }
  private dispatching = new Set<string>()
  private submitting = new Set<string>()
  // Only messages and tasks survive a restart. Notes, plans and project creation
  // rely on a specific configuration and stay in memory.
  private transient = new Map<string, Draft>()

  private pendingDrafts() {
    const drafts = new Map(this.transient)
    const { revision, settings } = this.config()
    for (const [key, row] of this.store.entries()) {
      if (
        row.kind === 'deliveryDraft' &&
        settings.workspaces.some((w) => w.id === row.draft.workspaceId && w.deliver)
      )
        drafts.set(key, { ...row.draft, revision })
    }
    return drafts
  }

  private async removeDraft(key: string) {
    if (this.store.get(key)?.kind === 'deliveryDraft') await this.store.delete(key)
    this.transient.delete(key)
  }

  async directory(includePresets = false, cached?: Awaited<ReturnType<Transport['list']>>) {
    const all = cached ?? (await this.transport.list())
    const presets =
      includePresets && this.config().settings.projects?.read ? await this.transport.presets() : undefined
    const { settings, revision } = this.config()
    const allowed = (key: string) => settings.workspaces.find((w) => w.id === key)
    const workspaces = await Promise.all(
      all.workspaces
        .filter((w) => allowed(w.id))
        .map(async (w) => {
          const grant = allowed(w.id)!
          const row = {
            ...w,
            deliver: grant.deliver,
            read: grant.read === true,
            ...(grant.continuous && grant.read && grant.deliver ? { continuous: true } : {}),
          }
          if (!includePresets || !row.read) return row
          const path = this.transport.workspacePath(w.id)
          return { ...row, path, pathStatus: await directoryState(path) }
        }),
    )
    if (this.config().revision !== revision) throw Error('授权已变化，请重新查询')
    return {
      ...(includePresets && {
        groups: settings.groups
          ?.filter((g) => g.members.length && g.members.every((m) => allowed(m.workspaceId)?.read))
          .map((g) => g.name),
      }),
      ...(presets ? { projectPresets: presets } : {}),
      workspaces,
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

  async goal(callerId: string, turn: OwnerTurn, input: unknown, fromTask = false) {
    const request = goalRequest.parse(input)
    const { sessionId, action, objective } = request
    const { rows, workspaces, verify } = await this.scope()
    const row = rows.find((s) => s.id === sessionId)
    if (!row?.read || sessionId === callerId) throw Error('请先确认目标普通会话和阅读授权')
    const { revision, settings } = this.config()
    const check = () => verify(row)
    if (action === 'get') {
      const goal = await this.transport.goal(request, check)
      check()
      ;(turn.goals ??= new Map()).set(sessionId, { configRevision: revision, goal })
      return { goal }
    }
    if (!workspaces.find((w) => w.id === row.workspaceId)?.deliver) throw Error('更改目标需要允许管理')
    const seen = turn.goals?.get(sessionId)
    if (!seen || seen.configRevision !== revision) throw Error('请先在本轮查询目标，核对版本和授权')
    const { budget, instruction: command } = readBudget(turn.text)
    if (turn.consumed && !fromTask) throw Error('本轮已处理，请勿重复操作')
    if (
      fromTask
        ? !workspaces.find((w) => w.id === row.workspaceId)?.continuous
        : !explicitGoal(command, action) ||
          controlQuestion.test(goalInstruction(command, action)) ||
          /[?？]$/.test(command.trim())
    )
      throw Error('请明确要求操作原生目标，咨询或否定不执行')
    if (!settings.mode || settings.mode === 'confirm') throw Error('确认模式请在目标会话中使用 /goal 操作')
    if (
      (action === 'create' || action === 'edit') &&
      (!objective ||
        !(fromTask ? command.includes(objective) : exactObjective(command, objective)) ||
        /不要|不得|禁止|不能|仅限|不允许|别|勿|无需|不必|只读|不准|不许|不用|先不|暂不/.test(
          command.replace(objective, ''),
        ))
    )
      throw Error('目标内容必须来自本轮用户原话')
    const effective = action === 'resume' ? seen.goal?.objective : objective
    if (
      effective &&
      ((settings.mode === 'assistant' && sensitive.test(effective)) ||
        (command.includes('只读') && !effective.includes('只读')))
    )
      throw Error('请在原生目标中完整核对限制和敏感操作')
    if (!fromTask) {
      const instruction = goalInstruction(command, action)
      // Include inaccessible names when detecting a mismatch, never in the response.
      const all = await this.transport.list()
      check()
      const named = all.workspaces.filter(
        (w) => (w.name && instruction.includes(w.name)) || instruction.includes(w.id),
      )
      const projects =
        named.length || settings.mode === 'unrestricted' ? named : workspaces.filter((w) => w.deliver)
      const sessions = all.sessions.filter(
        (s) => !s.assistant && (!named.length || s.workspaceId === row.workspaceId),
      )
      const mentioned = sessions.filter(
        (s) => (s.title && instruction.includes(s.title)) || instruction.includes(s.id),
      )
      const candidates =
        mentioned.length || settings.mode === 'unrestricted'
          ? mentioned
          : sessions.filter((s) => s.workspaceId === row.workspaceId)
      if (projects.some((w) => w.id !== row.workspaceId) || candidates.some((s) => s.id !== sessionId))
        throw Error('目标不唯一或与原话不符，请先澄清目标工作区和会话')
      if (turn.consumed) throw Error('本轮已处理，请勿重复操作')
    }
    if (
      budget &&
      (budget.automatic !== undefined || (action !== 'create' && !(action === 'resume' && !budget.rounds)))
    )
      throw Error('目标预算只支持创建时指定分钟和原生轮数，恢复时只可指定分钟。')
    if (action === 'create' && seen.goal && seen.goal.phase !== 'complete')
      throw Error('当前目标尚未结束，不可覆盖')
    const { lock, busy, active } = this.dispatchScope(row.workspaceId, sessionId)
    if (this.dispatching.has(lock)) throw Error('该工作区正在投递，未更改原生目标')
    this.dispatching.add(lock)
    try {
      if (action === 'create' || action === 'resume') {
        if (rows.some(busy) || (await this.tasks()).some(active))
          throw Error('目标范围内仍有执行中或送达待核对的任务，未启动原生目标')
        check()
        if (turn.consumed && !fromTask) throw Error('本轮已处理，请勿重复操作')
      }
      turn.consumed = true
      const goal = await this.transport.goal({ ...request, maxGoalRounds: budget?.rounds }, check, seen.goal)
      if (!goal) throw Error('原生目标操作后缺少回执，请先核对会话')
      if (goal.phase !== 'active' || goal.activation !== 'armed') return { executed: true, goal }
      const prior = Array.from(this.store.entries())
        .map(([, t]) => t)
        .find(
          (t): t is Task =>
            t.kind === 'task' &&
            t.sessionId === sessionId &&
            t.goal?.id === goal.id &&
            !t.ended &&
            !finished(t.status),
        )
      const key = prior?.id ?? randomUUID()
      const now = Date.now()
      const minutes = budget?.minutes ?? settings.followUp?.minutes ?? followDefaults.minutes
      const deadline =
        action === 'edit' && prior?.goal ? prior.goal.deadline : minutes ? now + minutes * 60000 : undefined
      const tracked = { id: goal.id, revision: goal.revision, deadline }
      try {
        await this.store.put(key, {
          kind: 'task',
          id: key,
          callerId,
          workspaceId: row.workspaceId,
          sessionId,
          messageId: '',
          title: goal.objective.slice(0, 100),
          goal: tracked,
          updatedAt: now,
          reportMode: preference(turn.text) ?? settings.reportMode ?? 'active',
          ...goalProgress(tracked, goal),
        })
      } catch (cause) {
        // The host may already be executing. Remove automatic continuation only
        // for this exact activation, without interrupting any current input.
        try {
          const stopped = await this.transport.goal({ action: 'disarm', sessionId }, check, goal)
          if (stopped?.activation !== 'disarmed') throw Error('未能核对续行状态')
        } catch (disarmError) {
          throw Error('目标登记失败，无法解除自动续行。请立即查看原生目标，不要重发。', {
            cause: new AggregateError([cause, disarmError]),
          })
        }
        throw Error('目标登记失败，已解除自动续行。本轮可能已开始，请核对目标会话，不要重发。', { cause })
      }
      return { executed: true, goal, taskId: key, deadline }
    } finally {
      this.dispatching.delete(lock)
    }
  }

  async command(callerId: string, turn: OwnerTurn, previous?: OwnerTurn, signal?: AbortSignal) {
    if (previous?.sessions) turn.previousSessions = previous.sessions
    if (previous?.sessionPlan?.sessionIds.length && !previous.consumed && confirmsSessionPlan(turn.text))
      turn.confirmedSessions = previous.sessionPlan
    const text = turn.text.trim()
    const stop =
      /^(?:请|帮我|请帮我)?(?:暂停|停|停下|停止|中断|打断)(?:当前任务|这项任务|本轮|执行|一下)?(?:吧)?[。！!]?$/u.test(
        text,
      )
    const named = /^(?:请|帮我|请帮我)?(?:暂停|停止|中断)「([^」]+)」(?:会话)?[。！!]?$/u.exec(text)
    const report = /^(?:请)?(?:让它|让他|叫它)(?:先)?汇报(?:进展|一下)?[。！!]?$/u.test(text)
    const numberedStop =
      /^(?:请)?(?:暂停|停止|中断)第([一二三四五六七八九十]|[1-9]\d*)[个项](?:任务)?[。！!]?$/u.exec(text) ??
      /^(?:请)?让第([一二三四五六七八九十]|[1-9]\d*)[个项](?:任务)?(?:停一下|暂停|停止)[。！!]?$/u.exec(text)
    const numberedAppend =
      /^(?:给)?第([一二三四五六七八九十]|[1-9]\d*)[个项](?:任务)?补充要求[：:]\s*(.+)$/u.exec(text)
    const ordinal = numberedStop?.[1] ?? numberedAppend?.[1]
    const append = numberedAppend?.[2] ?? /^补充要求[：:]\s*(.+)$/u.exec(text)?.[1]
    const summarize = /^(?:暂停|停下|停止|中断)(?:后|来，|，)让它总结(?:一下)?[。！!]?$/u.test(text)
    if (!stop && !named && !report && !append && !summarize && !ordinal) return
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
    } else if (ordinal || previous?.taskId || previous?.deliveryCount) {
      const deliveries = previous?.deliveries ?? previous?.controls
      if (ordinal) turn.controls = deliveries
      const number = ordinal ? Number(ordinal) || '一二三四五六七八九十'.indexOf(ordinal) + 1 : 0
      const taskId = ordinal
        ? deliveries?.[number - 1]?.taskId
        : (previous?.taskId ?? (previous?.deliveryCount === 1 ? deliveries?.[0]?.taskId : undefined))
      const live = (await this.tasks()).find((t) => t.id === taskId && t.callerId === callerId)?.live?.ref
      targets = live && (ordinal || !targets?.some((t) => !sameTarget(t, live))) ? [live] : []
    } else if (!targets) {
      targets = (await this.tasks())
        .filter((r) => r.callerId === callerId)
        .flatMap((r) => (r.live?.ref ? [r.live.ref] : []))
    }
    turn.targets = [...targets]
    if (targets.length !== 1)
      return { state: 'choose', notice: '无法确定唯一可控的执行轮次。请点任务卡，或说“暂停「会话名」”。' }
    if (append && this.config().settings.mode !== 'unrestricted' && sensitive.test(append))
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
      await this.dispatch(draft, { automatic: true, unchanged })
      return { state: 'sent', notice: '原轮已中断，已单独交办总结，不重新执行原任务。' }
    }
    return this.control(
      { ref: targets[0], action: report ? 'report' : append ? 'append' : 'stop', body: append },
      callerId,
      undefined,
      turn.images,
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
      {
        title: task.title,
        status: task.status,
        progress:
          task.detail.length > 1600 ? task.detail.slice(0, 800) + '…' + task.detail.slice(-800) : task.detail,
      },
    ])
    const ai = (await this.generate(facts, 'result')).trim().slice(0, 240)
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
  private syncingPlans?: Promise<void>
  private async collectDeliveries() {
    if (![...this.store.entries()].some(([, row]) => row.kind === 'automation')) return
    const revision = this.config().revision
    for (const { entry, owned, workspaceId } of await this.scopedPlans()) {
      const last = entry.lastDelivery
      if (!owned || !last) continue
      const record = this.store.get(entry.id)
      if (record?.kind !== 'automation' || this.config().revision !== revision) continue
      const sessionId = last.targetSessionId
      if (!this.transport.contains(workspaceId, sessionId)) continue
      // DSH may include several rules in one message. Only one result belongs to that delivery.
      const id = 'delivery-' + last.messageId
      if (this.store.get(id)) continue
      await this.store.put(id, {
        kind: 'task',
        id,
        callerId: record.callerId,
        workspaceId,
        sessionId,
        title: '定时 · ' + entry.title,
        messageId: last.messageId,
        status: 'delivered',
        feedback: record.feedback ?? 'auto',
        reportMode:
          record.feedback === 'main' && this.config().settings.reportMode === 'board'
            ? 'active'
            : (this.config().settings.reportMode ?? 'active'),
        detail: '定时消息已送达，等待本轮结果',
        updatedAt: Date.parse(last.deliveredAt),
      })
    }
  }
  reportContext(caller: string, inputId: string, sender: string) {
    const batch = this.reportBatch(caller, inputId)
    if (!batch.length || !batch.some((t) => t.sessionId === sender)) return
    const limit = Math.min(6000, Math.floor(12000 / batch.length))
    const facts = batch.map((t) => {
      const answer = t.warning || resultText(t.detail)
      return {
        taskId: t.id,
        sessionId: t.sessionId,
        title: t.title,
        status: t.status,
        answer:
          answer.length <= limit
            ? answer
            : answer.slice(0, Math.ceil(limit / 2)) +
              '…已省略，按会话 ID 查原文…' +
              answer.slice(-Math.floor(limit / 2)),
      }
    })
    const others: Task[] = []
    for (const [, t] of this.store.entries()) {
      if (
        t.kind !== 'task' ||
        t.callerId !== caller ||
        t.reportMode === 'board' ||
        t.wake?.id === inputId ||
        quietUntil(t, this.config().settings.quietHours) ||
        !this.canAccess(t, true) ||
        receiptFlags(t, this.config().settings.autoHide).hidden
      )
        continue
      if (
        t.status === 'blocked' ||
        (t.status === 'review' && !t.answered) ||
        (t.status === 'running' && batch.some((b) => b.workspaceId === t.workspaceId))
      )
        others.push(t)
    }
    const attention = others
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 3)
      .map((t) => ({ title: t.title, status: t.status }))
    return JSON.stringify({ results: facts, attention })
  }

  private reportBatch(caller: string, inputId: string) {
    const batch: Task[] = []
    for (const [, t] of this.store.entries()) {
      if (t.kind === 'task' && t.callerId === caller && t.wake?.id === inputId && this.canAccess(t, true))
        batch.push(t)
    }
    return batch
  }

  private reporting = new Set<string>()
  private async finishReport(task: Task, status: 'spoken' | 'fallback') {
    let claimed = false
    await this.changeTask(task.id, (row) => {
      if (
        row.receipt !== task.receipt ||
        row.reportStatus ||
        row.status === 'closed' ||
        !this.canAccess(row, true) ||
        (task.wake ? row.wake?.id !== task.wake.id : !row.chatPending)
      )
        return row
      claimed = true
      return { ...row, reportStatus: status, wake: undefined, chatPending: true }
    })
    if (claimed) await this.postResult(task, task.receipt!)
  }

  private async settleReports(tasks: Task[]) {
    const outcomes = new Map<string, Awaited<ReturnType<Delivery['reportOutcome']>>>()
    for (const task of tasks) {
      const wake = task.wake
      if (!wake || !this.canAccess(task, true) || this.reporting.has(task.callerId)) continue
      let status = outcomes.get(wake.id)
      if (!status) {
        status = await this.transport.reportOutcome(task.callerId, wake)
        outcomes.set(wake.id, status)
      }
      if (status !== 'pending') await this.finishReport(task, status)
    }
  }

  private async wakeAssistant(batch: Task[]) {
    const { callerId, sessionId } = batch[0]
    if (this.reporting.has(callerId)) return
    this.reporting.add(callerId)
    try {
      let prepared
      try {
        prepared = await this.transport.prepareReport(callerId, sessionId, batch.length)
      } catch (error) {
        // Only transient failures before enqueue are safe to retry.
        const transient =
          error instanceof Error && /ETIMEDOUT|EAGAIN|ECONNRESET|暂时不可用|超时/.test(error.message)
        for (const t of batch) {
          if (transient && (t.retryCount ?? 0) < 2)
            await this.changeTask(t.id, (row) =>
              row.receipt === t.receipt && row.chatPending
                ? { ...row, retryCount: (row.retryCount ?? 0) + 1, reportAt: Date.now() + 3000 }
                : row,
            )
          else await this.finishReport(t, 'fallback')
        }
        return
      }
      if (!prepared) return
      const { id, after } = prepared
      for (const t of batch) {
        await this.changeTask(t.id, (row) =>
          row.chatPending && row.receipt === t.receipt && !row.wake && this.canAccess(row, true)
            ? { ...row, wake: { id, after }, chatPending: false }
            : row,
        )
      }
      const current = this.reportBatch(callerId, id)
      if (
        current.length === batch.length &&
        !current.some((row) => quietUntil(row, this.config().settings.quietHours)) &&
        prepared.send()
      )
        return
      for (const t of batch)
        await this.changeTask(t.id, (row) =>
          row.wake?.id === id ? { ...row, wake: undefined, chatPending: true } : row,
        )
    } finally {
      this.reporting.delete(callerId)
    }
  }

  async supervise(checkPlans = true) {
    if (!checkPlans) return this.superviseTasks()
    this.syncingPlans ??= this.collectDeliveries().finally(() => {
      this.syncingPlans = undefined
    })
    // A schedule service outage must not block ongoing ordinary task receipts.
    try {
      await this.syncingPlans
    } catch (error) {
      await this.superviseTasks()
      throw error
    }
    await this.superviseTasks()
  }
  private expiring = new Set<string>()
  private async superviseGoals() {
    for (const [, t] of this.store.entries()) {
      if (
        t.kind !== 'task' ||
        !t.goal ||
        t.goal.pauseReason ||
        t.goal.budgetPaused ||
        finished(t.status) ||
        t.ended ||
        this.expiring.has(t.id)
      )
        continue
      const tracked = t.goal
      const permitted = () =>
        this.canAccess(t, true) &&
        this.config().settings.workspaces.some((w) => w.id === t.workspaceId && w.deliver)
      if (!permitted()) continue
      this.expiring.add(t.id)
      try {
        const expired = tracked.deadline !== undefined && tracked.deadline <= Date.now()
        const stalled = expired ? undefined : await this.transport.goalStall(t.sessionId, tracked)
        if (!expired && !stalled) continue
        const result = await this.transport.goal(
          { sessionId: t.sessionId, action: 'pause' },
          () => {
            if (!permitted()) throw Error('目标权限已变更')
          },
          {
            id: tracked.id,
            revision: tracked.revision,
            activation: 'armed',
            cursor: stalled?.cursor,
          },
          true,
        )
        if (result)
          await this.changeTask(t.id, (current) =>
            current.goal?.id === tracked.id && current.goal.revision === tracked.revision
              ? { ...current, goal: { ...tracked, budgetPaused: expired, pauseReason: stalled?.reason } }
              : current,
          )
      } catch (error) {
        console.warn('未能检查或暂停原生目标', t.id, error)
      } finally {
        this.expiring.delete(t.id)
      }
    }
  }
  isEvidenceRequest(sessionId: string, messageId: string, sender: string) {
    for (const [, row] of this.store.entries()) {
      if (
        row.kind === 'task' &&
        row.follow?.count &&
        row.messageId === messageId &&
        row.sessionId === sessionId &&
        row.callerId === sender
      )
        return true
    }
    return false
  }

  private async requestEvidence(task: Observed) {
    const { id, workspaceId, sessionId, messageId, callerId, follow, evidence } = task
    if (!follow || !evidence || this.submitting.has(id)) return
    const { settings, revision } = this.config()
    const { lock, busy, active } = this.dispatchScope(workspaceId, sessionId)
    if (this.dispatching.has(lock)) return
    this.dispatching.add(lock)
    this.submitting.add(id)
    let dispatched = false
    let reserved: string | undefined
    const check = () => {
      if (
        this.config().revision !== revision ||
        !this.canFollow(task) ||
        stopReason(follow, evidence, settings.followUp)
      )
        throw Error('补证条件已变化')
    }
    try {
      check()
      if (
        (await this.directory()).sessions.some(busy) ||
        (await this.tasks()).some((other) => other.id !== id && active(other))
      )
        throw Error('同一执行范围仍有忙碌会话或未结束任务')
      check()
      const current = this.store.get(id)
      if (
        current?.kind !== 'task' ||
        current.messageId !== messageId ||
        current.ended ||
        current.follow?.stopped ||
        finished(current.status)
      )
        return
      await this.transport.send({
        workspaceId,
        sessionId,
        callerId,
        title: task.title,
        message: evidenceQuestion,
        afterMessageId: messageId,
        beforeSend: async (ref) => {
          check()
          await this.changeTask(id, (row) => {
            if (row.messageId !== messageId || row.ended || finished(row.status))
              throw Error('任务状态已变化')
            reserved = ref.messageId
            return {
              ...row,
              messageId: ref.messageId,
              status: 'pending',
              detail: '正在补问已有验证依据',
              updatedAt: Date.now(),
              follow: { ...follow, count: follow.count + 1, previous: evidence },
            }
          })
        },
        onDispatch: () => {
          check()
          dispatched = true
        },
      })
    } catch (error) {
      // An ambiguous enqueue stays attached to its new message ID. Never try that delivery twice.
      if (dispatched) throw error
      await this.changeTask(id, (row) =>
        row.messageId !== (reserved ?? messageId)
          ? row
          : {
              ...row,
              messageId,
              follow: {
                ...follow,
                stopped: '未继续补证。' + (error instanceof Error ? error.message : String(error)),
              },
            },
      )
    } finally {
      this.submitting.delete(id)
      this.dispatching.delete(lock)
    }
  }

  private canFollow(row: Task) {
    const { settings } = this.config()
    return (
      !!settings.mode &&
      settings.mode !== 'confirm' &&
      this.canAccess(row, true) &&
      settings.workspaces.some((w) => w.id === row.workspaceId && w.deliver)
    )
  }

  private async superviseTasks() {
    await this.superviseGoals()
    let tasks = await this.tasks()
    const missing = tasks.filter((t) => t.evidence)
    for (const task of missing) await this.requestEvidence(task)
    if (missing.length) tasks = await this.tasks()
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
    await this.settleReports(tasks)
    const batches = new Map<string, Task[]>()
    for (const task of tasks) {
      if (!task.chatPending || !task.receipt || task.syncError || !this.canAccess(task, true)) continue
      if (task.reportMode === 'card' || !task.reportMode || task.reportStatus)
        await this.postResult(task, task.receipt)
      else {
        const batch = batches.get(task.callerId) ?? []
        batch.push(task)
        batches.set(task.callerId, batch)
      }
    }
    for (const batch of batches.values()) {
      const now = Date.now()
      const hours = this.config().settings.quietHours
      const ready = batch.filter((t) => {
        if (quietUntil(t, hours, now)) return false
        // Only the short coalescing window can end early when another result is due.
        const scheduled = t.reportMode === 'daily' || t.reportMode === 'digest' || t.retryCount
        return !scheduled || (t.reportAt ?? 0) <= now
      })
      if (ready.some((t) => (t.reportAt ?? 0) <= now)) await this.wakeAssistant(ready.reverse().slice(0, 12))
    }
    for (const task of tasks) {
      if (
        !task.syncError &&
        task.aiPending &&
        task.receipt &&
        ['completed', 'partial', 'failed', 'review', 'cancelled'].includes(task.status)
      )
        await this.summarize(task)
    }
  }
  async control(
    request: unknown,
    callerId?: string,
    automatic?: { guard: object; id: string; repeat: number },
    images?: ImageRef[],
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
    return this.transport.control(
      ref,
      action,
      allowed,
      callerId || settings.main,
      body,
      automatic?.repeat,
      action === 'append' ? images : undefined,
    )
  }
  // A model can select only a live turn observed during this owner request.
  async controlSession(callerId: string, turn: OwnerTurn, input: unknown) {
    const { sessionId, action, imageNumbers } = z
      .object({
        sessionId: id,
        action: z.enum(['stop', 'report', 'append']),
        imageNumbers: z.string().optional(),
      })
      .parse(input)
    if (turn.consumed) throw Error('本轮已处理，请勿重复操作')
    const { revision, settings } = this.config()
    const text = turn.text.trim()
    const intent = { stop: stopIntent, report: /汇报|报告进度|催一下/, append: supplemental }
    if (
      !intent[action].test(text) ||
      (action === 'append' ? unclearAppend(text) : controlQuestion.test(text)) ||
      (action === 'stop' &&
        /定时任务|定时计划|暂停计划|暂停自动化|自动化计划|停止跟踪|结束跟踪|停用|不停/.test(text))
    )
      return {
        state: 'needs_clarification',
        executed: false,
        notice: '未控制会话，请核对用户是否明确要求操作当前执行轮次。',
      }
    if (
      !['assistant', 'unrestricted'].includes(settings.mode ?? 'confirm') ||
      (action === 'append' && settings.mode !== 'unrestricted' && sensitive.test(text))
    )
      return { state: 'confirm', executed: false, notice: '请在原会话或监视栏核对后操作。' }
    const refs = turn.targets?.filter((ref) => ref.sessionId === sessionId) ?? []
    const choose = { state: 'choose', executed: false, notice: '请先查目标会话状态，确认唯一运行轮次。' }
    if (refs.length !== 1) return choose
    const { sessions, workspaces } = await this.directory()
    const named = sessions.filter(
      (s) => text.includes(s.id) || (s.title && s.title !== '未命名会话' && text.includes(s.title)),
    )
    const projects = workspaces.filter((w) => w.name && text.includes(w.name))
    const target = sessions.find((s) => s.id === sessionId)
    if (
      !target ||
      (projects.length && !projects.some((w) => w.id === target.workspaceId)) ||
      (!named.length &&
        sessions.some(
          (s) =>
            s.busy &&
            s.id !== sessionId &&
            (!projects.length || projects.some((w) => w.id === s.workspaceId)),
        )) ||
      (named.length && (named.length !== 1 || named[0].id !== sessionId)) ||
      (!named.length && turn.targets?.length !== 1)
    )
      return choose
    if (this.config().revision !== revision || turn.consumed) throw Error('本轮或授权已变化')
    turn.consumed = true
    const result = await this.control(
      {
        ref: refs[0],
        action,
        body: action === 'append' ? (appendInstruction(text)?.[2] ?? text) : undefined,
      },
      callerId,
      undefined,
      action === 'append' ? selectImages(turn.images, imageNumbers) : undefined,
    )
    return { ...result, executed: true, sessionId }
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
      this.transient.delete(draft.id)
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
      for (const other of this.transient.values()) {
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
          images: draft.images,
          reportMode: draft.reportMode,
          noFollow: draft.noFollow,
          brief: draft.brief,
          title: draft.body.slice(0, 64),
        }
        this.transient.set(task.id, task)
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
    const drafts = [...this.pendingDrafts().values()].filter((d) => d.callerId === callerId)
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

  private scheduler() {
    if (!this.transport.scheduler) throw Error('未启用 DSH 自动化服务')
    return this.transport.scheduler()
  }
  scheduleMemoryEnabled() {
    return this.config().settings.scheduleMemory === true
  }

  async scheduledMemory(sessionId: string, messageId: string, query: string) {
    if (!this.scheduleMemoryEnabled()) throw Error('定时任务记忆查询未开启')
    const term = id.max(250).parse(query)
    const { revision } = this.config()
    const delivered = (await this.scheduler().catalog()).filter(
      (e) => e.lastDelivery?.messageId === messageId && e.lastDelivery.targetSessionId === sessionId,
    )
    // The scheduler may merge several rules into one message, including unrelated ones.
    const binding = delivered.length === 1 ? this.store.get(delivered[0].id) : undefined
    const current = this.config()
    if (
      current.revision !== revision ||
      binding?.kind !== 'automation' ||
      !current.settings.workspaces.some((w) => w.id === binding.workspaceId && w.read && w.deliver) ||
      !this.transport.contains(binding.workspaceId, sessionId)
    )
      throw Error('无权为这条定时消息查询记忆')
    const notes = this.recordNotes().filter((n) => {
      if (sensitive.test(n.title + '\n' + n.text)) return false
      return (
        n.entry.category === 'fact' ||
        (n.entry.category === 'project' &&
          n.entry.members.every(
            (m) => m.workspaceId === binding.workspaceId && (!m.sessionId || m.sessionId === sessionId),
          ))
      )
    })
    return matchRecords(notes, term)
      .slice(0, 5)
      .map((n) => ({
        citation: n.source + '《' + n.title + '》',
        category: n.entry.category,
        text: n.text,
      }))
  }

  private async scopedPlans(cached?: Awaited<ReturnType<Transport['list']>>) {
    const { revision, settings } = this.config()
    const entries = await this.scheduler().catalog()
    const directory = await this.directory(false, cached)
    if (revision !== this.config().revision) throw Error('授权已变化，请重新查询计划')
    const ordinary = new Map(directory.sessions.map((s) => [s.id, s]))
    return entries.flatMap((entry) => {
      const t = entry.target
      const session = t.kind === 'session' ? ordinary.get(t.sessionId) : undefined
      const workspaceId =
        t.kind === 'session'
          ? session?.workspaceId
          : t.create.cwd && t.create.agentPreset !== 'gw-assistant'
            ? this.transport.workspaceOf(t.create.cwd)
            : undefined
      if (!workspaceId || !settings.workspaces.some((w) => w.id === workspaceId && w.read && w.deliver))
        return []
      const workspace = directory.workspaces.find((w) => w.id === workspaceId)
      if (!workspace || (session && !this.transport.contains(workspaceId, session.id))) return []
      const binding = this.store.get(entry.id)
      const owned = binding?.kind === 'automation' && binding.workspaceId === workspaceId
      return [
        {
          entry,
          workspaceId,
          sessionId: session?.id ?? '',
          owned,
          target:
            workspace.name +
            ' / ' +
            (session ? session.title + ' · ' + session.id : t.kind === 'new' ? '每次新建' : '首次新建并复用'),
        },
      ]
    })
  }

  async plans(cached?: Awaited<ReturnType<Transport['list']>>) {
    const scoped = await this.scopedPlans(cached)
    return scoped
      .map(({ entry: e, workspaceId, sessionId, target, owned }) => ({
        id: e.id,
        title: e.title,
        workspaceId,
        sessionId,
        target,
        owned,
        rule: planRule(e),
        status: e.status,
        next: e.status === 'active' ? e.scheduledAt : undefined,
        lastDelivered: e.lastDelivery?.deliveredAt,
        running: !!e.executionActive,
      }))
      .sort((a, b) => (a.next ?? '~').localeCompare(b.next ?? '~'))
  }

  private async pauseRemoved(workspaces: { id: string; read?: boolean; deliver: boolean }[]) {
    const removed = new Set(
      this.config()
        .settings.workspaces.filter(
          (w) => w.deliver && !workspaces.some((n) => n.id === w.id && n.deliver && n.read),
        )
        .map((w) => w.id),
    )
    if (![...this.store.entries()].some(([, r]) => r.kind === 'automation' && removed.has(r.workspaceId)))
      return
    for (const { entry, workspaceId, owned } of await this.scopedPlans()) {
      if (!owned || !removed.has(workspaceId) || entry.status !== 'active') continue
      const result = await this.scheduler().edit({
        id: entry.id,
        action: 'update',
        patch: { active: false },
        expectedUpdatedAt: entry.updatedAt ?? null,
      })
      if ('code' in result && result.code !== 'schedule_not_found')
        throw Error('计划有变化，授权尚未保存。请核对已暂停的计划后重试')
    }
  }

  private async proposeEdit(callerId: string, input: unknown, turn?: OwnerTurn) {
    const change = editPlan.parse(input)
    if (!turn || !editInstruction(turn.text, change))
      return { executed: false, state: 'needs_clarification', notice: '未修改，请明确计划和操作' }
    const { revision, settings } = this.config()
    const scoped = await this.scopedPlans()
    const row = scoped.find((s) => s.entry.id === change.scheduleId)
    if (!row) throw Error('计划不可用或无管理权限')
    const { entry, workspaceId, sessionId, target } = row
    if (change.when) {
      change.when = resolveWhen(change.when, settings.scheduleTime)
      timingOf(change.when)
    }
    const draft: Extract<Draft, { kind: 'schedule' }> = {
      kind: 'schedule',
      id: randomUUID(),
      callerId,
      revision,
      workspaceId,
      sessionId,
      target,
      when: change.when ?? planRule(entry),
      title: entry.title,
      body: change.body ?? entry.prompt,
      edit: { ...change, version: entry.updatedAt ?? null },
    }
    const explicit = scoped.filter((s) => turn.text.includes(s.entry.id))
    const named = explicit.length ? explicit : scoped.filter((s) => turn.text.includes(s.entry.title))
    if (turn.consumed || this.config().revision !== revision) throw Error('已处理或授权已变化')
    if (named.length && (named.length !== 1 || named[0].entry.id !== entry.id))
      return { executed: false, state: 'needs_clarification', notice: '目标计划不唯一，请指定计划 ID' }
    turn.consumed = true
    this.transient.set(draft.id, draft)
    if (
      named.length &&
      (settings.mode === 'unrestricted' ||
        (settings.mode === 'assistant' && change.action !== 'delete' && !sensitive.test(turn.text))) &&
      allowsDelegation(draft, turn.text)
    ) {
      try {
        return await this.submitPlan(draft)
      } finally {
        this.transient.delete(draft.id)
      }
    }
    return {
      id: draft.id,
      executed: false,
      state: 'pending_confirmation',
      target,
      notice: '请到任务页核对计划变更',
    }
  }

  private scheduling = false

  private async planTarget(workspaceId: string, sessionId: string) {
    const target = await this.target(workspaceId, sessionId)
    if (!this.config().settings.workspaces.some((w) => w.id === workspaceId && w.read && w.deliver))
      throw Error('定时任务需允许管理')
    return target
  }

  private async submitPlan(draft: Extract<Draft, { kind: 'schedule' }>) {
    if (this.scheduling || this.saving) throw Error('正在保存计划或授权，请核对后再试')
    this.scheduling = true
    this.submitting.add(draft.id)
    try {
      const { workspaceId, sessionId, callerId, title, body, when, target } = draft
      const host = this.scheduler()
      if (draft.edit) {
        const edit = draft.edit
        const row = (await this.scopedPlans()).find((r) => r.entry.id === edit.scheduleId)
        if (
          !row ||
          row.workspaceId !== workspaceId ||
          row.target !== target ||
          (row.entry.updatedAt ?? null) !== edit.version ||
          this.config().revision !== draft.revision
        )
          throw Error('计划或授权已变化，请重新查询')
        this.transient.delete(draft.id)
        const args = { id: row.entry.id, expectedUpdatedAt: edit.version }
        const result = await host.edit(
          edit.action === 'delete'
            ? { ...args, action: 'delete' }
            : {
                ...args,
                action: 'update',
                patch:
                  edit.action === 'update'
                    ? {
                        ...(edit.when ? { timing: timingOf(edit.when) } : {}),
                        ...(edit.body ? { prompt: edit.body } : {}),
                      }
                    : { active: edit.action === 'resume' },
              },
          callerId as SessionId,
        )
        if ('code' in result) throw Error('计划已变化，未修改，请重新查询')
        if ('deleted' in result && row.owned) await this.store.delete(result.id)
        return {
          executed: true,
          state: 'deleted' in result ? 'deleted' : result.status,
          scheduleId: result.id,
          next: 'scheduledAt' in result && result.status === 'active' ? result.scheduledAt : undefined,
          notice: '计划已变更。已进入会话的消息不受影响。',
        }
      }
      const entries = await this.scopedPlans()
      if (
        (await this.planTarget(workspaceId, sessionId)) !== target ||
        this.config().revision !== draft.revision ||
        !this.transient.has(draft.id)
      )
        throw Error('定时目标或授权已变化，请重新提出')
      const timing = timingOf(when)
      if (!sessionId) {
        await this.requirePreset(draft.preset ?? 'standard')
        if (this.transport.workspaceOf(this.transport.workspacePath(workspaceId)) !== workspaceId)
          throw Error('目标工作区目录不唯一，请指定已有普通会话')
      }
      if (
        entries.some(
          (e) =>
            e.entry.status !== 'ended' &&
            e.workspaceId === workspaceId &&
            (sessionId
              ? e.sessionId === sessionId
              : e.owned && e.entry.target.kind === (draft.destination === 'fresh' ? 'new' : 'new_once')) &&
            e.entry.prompt === body &&
            sameTiming(e.entry, timing),
        )
      )
        throw Error('已有同内容的计划，请查询后修改，未重复创建')
      const actor = callerId as SessionId
      this.transient.delete(draft.id)
      const entry = await host.create(
        {
          title,
          prompt: body,
          timing,
          target: sessionId
            ? { kind: 'session', sessionId: sessionId as SessionId }
            : {
                kind: draft.destination === 'fresh' ? 'new' : 'new_once',
                create: {
                  cwd: this.transport.workspacePath(workspaceId),
                  agentPreset: draft.preset ?? 'standard',
                },
              },
        },
        actor,
      )
      try {
        await this.store.put(entry.id, {
          kind: 'automation',
          workspaceId,
          callerId,
          id: entry.id,
          feedback: draft.feedback ?? 'auto',
        })
      } catch (cause) {
        throw Error('DSH 已创建 ' + entry.id + '，助理未能登记跟踪。请到自动化任务核对，勿重复创建。', {
          cause,
        })
      }
      return {
        executed: true,
        state: 'scheduled',
        feedback: draft.feedback ?? 'auto',
        target,
        scheduleId: entry.id,
        next: entry.scheduledAt,
        when,
        timeZone: zone(),
        notice: '已登记到 DSH 自动化任务，尚未执行。',
      }
    } finally {
      this.submitting.delete(draft.id)
      this.scheduling = false
    }
  }

  async propose(callerId: string, input: unknown, turn?: OwnerTurn) {
    if (turn?.consumed && !turn.deliveries) throw Error('本轮已执行或尝试过该操作，请先核对结果，勿重复提交')
    if (
      typeof input === 'object' &&
      input &&
      'kind' in input &&
      input.kind === 'schedule' &&
      'action' in input &&
      input.action !== 'create'
    )
      return this.proposeEdit(callerId, input, turn)
    const request = proposal.parse(input)
    const { budget, instruction: ownerInstruction } = readBudget(turn?.text ?? '')
    if (budget && (request.kind !== 'task' || budget.rounds))
      throw Error('普通交办预算只适用于跟踪任务，可指定分钟和自动交办次数。设置原生轮数请明确要求创建目标。')
    // Only direct deliveries may share a user turn. Controls, schedules and writes stay exclusive.
    const batch =
      turn &&
      this.config().settings.mode === 'unrestricted' &&
      (request.kind === 'task' || request.kind === 'message')
    if (turn?.consumed && !batch) throw Error('本轮已执行交办，请另行提出其他操作')
    // Reserve positions before target lookups. A slow or rejected item must not renumber later controls.
    const item = batch && turn ? (turn.deliveryCount = (turn.deliveryCount ?? 0) + 1) : undefined
    if (
      turn &&
      (request.kind === 'message' || request.kind === 'task') &&
      stopIntent.test(turn.text) &&
      controlQuestion.test(turn.text) &&
      !turn.text.includes(request.body)
    )
      return {
        executed: false,
        state: 'needs_clarification',
        notice: '用户在询问停止能力或限制操作，未重新发送任务。',
      }
    const config = this.config()
    const withImages =
      request.kind === 'task' || request.kind === 'message' || (request.kind === 'project' && request.body)
    const images = withImages ? selectImages(turn?.images, request.imageNumbers) : undefined
    const base = {
      ...(images && { images }),
      id: randomUUID(),
      callerId,
      revision: config.revision,
      ...((request.kind === 'task' || request.kind === 'project') && turn
        ? {
            budget,
            reportMode: preference(turn.text),
            ...(noFollow.test(turn.text) ? { noFollow: true as const } : {}),
          }
        : {}),
    }
    if (request.kind === 'schedule') {
      const command = turn && scheduleInstruction(turn.text, request.body, request.when)
      if (!turn || !command)
        return {
          executed: false,
          state: 'needs_clarification',
          notice: '没有创建。请明确创建意图、目标、唯一时间和任务原文。',
        }
      if (/^(每天|每日)$/.test(request.when) && !config.settings.scheduleTime)
        return {
          executed: false,
          state: 'needs_clarification',
          notice: '未设置每日默认时刻，请问每天几点执行？',
        }
      request.when = resolveWhen(request.when, config.settings.scheduleTime)
      timingOf(request.when)
      const target = await this.planTarget(request.workspaceId, request.sessionId)
      if (!request.sessionId) await this.requirePreset(request.preset ?? 'standard')
      else if (request.preset || request.destination === 'fresh')
        throw Error('已有会话不能同时指定新会话预设或每次新建')
      const draft = { ...request, ...base, target }
      if (turn.consumed || this.config().revision !== base.revision) throw Error('本轮已执行或授权已变化')
      turn.consumed = true
      this.transient.set(draft.id, draft)
      const automatic =
        config.settings.mode === 'unrestricted' ||
        (config.settings.mode === 'assistant' && !sensitive.test(turn.text + request.title))
      if (
        automatic &&
        !conflictsWithReadOnlyRequest(draft, turn.text) &&
        allowsDelegation(draft, command) &&
        turn.text.includes(request.body) &&
        /定时|自动化|安排|让|创建|新建|帮我|给我|请/.test(command)
      ) {
        try {
          return await this.submitPlan(draft)
        } finally {
          this.transient.delete(draft.id)
        }
      }
      return {
        id: draft.id,
        executed: false,
        state: 'pending_confirmation',
        target,
        when: request.when,
        timeZone: zone(),
        notice: '仅生成定时草稿，请到任务页确认。',
      }
    }
    if (
      (request.kind === 'task' || request.kind === 'message' || request.kind === 'project') &&
      turn &&
      /(?:设(?:置|个)?|创建|新建|安排)(?:一个|个)?(?:定时|自动化)任务|每天(?:早上|上午|下午|晚上|中午|凌晨)?\s*[一二两三四五六七八九十\d]+[点:：]|每隔\d+(分钟|小时)/.test(
        turn.text.replace(request.body ?? '', ''),
      )
    )
      return {
        executed: false,
        state: 'needs_clarification',
        notice: '涉及定时执行，请使用 assistant_schedule，未即时发送。',
      }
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
      let entry: Entry | undefined
      if (request.kind === 'write') {
        if (request.sessionId && !request.workspaceId) throw Error('指定会话时需要工作区')
        const scoped = request.workspaceId || request.group
        const kind = request.category ?? note?.entry?.category ?? (scoped ? 'project' : undefined)
        if (scoped && kind !== 'project') throw Error('只有项目交接可以绑定工作区或分组')
        if (note && !!note.entry !== !!kind) throw Error('普通笔记和交接记录不可互相覆盖')
        if (request.noteId && note?.entry && (kind === 'project') !== (note.entry.category === 'project'))
          throw Error('项目与个人档案需分别维护')
        if (kind) {
          const origin = { at: Date.now(), callerId }
          if (kind === 'project') {
            const prior = note?.entry?.category === 'project' ? note.entry.members : undefined
            if (request.group && request.workspaceId) throw Error('请指定工作区或分组之一')
            // Corrections keep the original audience, even if a group has been edited.
            const members =
              prior ??
              (request.group
                ? config.settings.groups?.find((g) => g.name === request.group)?.members
                : request.workspaceId
                  ? [{ workspaceId: request.workspaceId, sessionId: request.sessionId || undefined }]
                  : undefined)
            if (!members?.length) throw Error('项目交接需要指定可读的工作区、会话或已有分组')
            entry = { ...origin, category: kind, members }
            if (!this.visibleEntry(entry)) throw Error('关联项目无阅读权限或会话已移出')
          } else entry = { ...origin, category: kind }
        }
      }
      draft = {
        ...base,
        ...request,
        target: source,
        previousTitle: note?.title,
        previous: note?.text,
        previousEntry: note?.entry,
        entry,
        title: request.kind === 'write' ? request.title : note!.title,
        body: request.kind === 'write' ? request.body : note!.text,
      }
    } else {
      const target = await this.target(request.workspaceId, request.sessionId)
      if (config.revision !== this.config().revision) throw Error('权限已变化')
      if (request.kind === 'task') {
        const previous = request.replaceId
          ? this.pendingDrafts().get(request.replaceId)
          : [...this.pendingDrafts().values()].find(
              (d) =>
                d.kind === 'task' &&
                d.workspaceId === request.workspaceId &&
                d.sessionId === request.sessionId &&
                d.callerId === callerId &&
                d.body === request.body &&
                d.images?.length === images?.length &&
                !d.images?.some((image, index) => image.attachmentId !== images?.[index].attachmentId),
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
    if (turn?.consumed && !(batch && turn.deliveries)) throw Error('本轮已执行，请核对原操作')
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
    // Older prompts sometimes send a follow-up as a second assistant_draft task.
    if (
      turn &&
      (draft.kind === 'task' || draft.kind === 'message') &&
      draft.sessionId &&
      supplemental.test(turn.text) &&
      !unclearAppend(turn.text) &&
      !draft.replaceId &&
      (draft.body.replace(/^补充要求[：:]\s*/, '') === turn.text.trim() || turn.text.includes(draft.body))
    ) {
      const active = (await this.tasks()).filter((t) => t.callerId === callerId && t.live?.ref)
      const current = active.find(
        (t) => t.sessionId === draft.sessionId && t.workspaceId === draft.workspaceId,
      )
      if (current?.live?.ref) {
        if (active.length !== 1 && !turn.text.includes(current.sessionId))
          return {
            state: 'choose',
            executed: false,
            notice: '有多个运行中的交办，请明确目标后使用会话控制。',
          }
        const ref = current.live.ref
        if (turn.targets && (turn.targets.length !== 1 || !sameTarget(ref, turn.targets[0])))
          return { state: 'choose', executed: false, notice: '已查询的目标与交办不一致，请核对。' }
        turn.targets = [ref]
        const result = await this.controlSession(callerId, turn, {
          sessionId: current.sessionId,
          action: 'append',
          imageNumbers: draft.imageNumbers,
        })
        if (result.executed) turn.taskId = current.id
        return { ...result, taskId: current.id }
      }
    }
    const raw = ownerInstruction.trim()
    const instruction = draft.reportMode === 'board' ? withoutQuietRequest(raw) : raw
    const delegated = unrestricted && !needsReview && allowsDelegation(draft, instruction)
    if (
      turn &&
      (delegated ||
        (config.settings.mode === 'assistant' &&
          directRequest(draft, instruction, command) &&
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
      if (turn.consumed && !(batch && turn.deliveries)) throw Error('本轮已执行，勿重复提交')
      let slot: DeliverySlot | undefined
      if (item !== undefined && (draft.kind === 'task' || draft.kind === 'message')) {
        const deliveries = (turn.deliveries ??= [])
        const { workspaceId, sessionId } = draft
        if (
          deliveries.some((d) => {
            if (d.workspaceId !== workspaceId || (d.sessionId !== sessionId && d.createdId !== sessionId))
              return false
            // This slot was refused before send. Only its original blocker can release it.
            const blocker = d.blockedBy && this.store.get(d.blockedBy)
            return !(blocker && blocker.kind === 'task' && (finished(blocker.status) || blocker.ended))
          })
        )
          throw Error('本轮已执行或尝试向这个目标投递，请核对回执，勿重复提交')
        slot = { workspaceId, sessionId }
        deliveries[item - 1] = slot
      }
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
      let ref
      if (draft.kind === 'task' || draft.kind === 'message') {
        if (
          draft.kind === 'task' &&
          draft.sessionId &&
          !draft.images?.length &&
          !replacedId &&
          budget?.automatic === undefined &&
          config.settings.workspaces.some(
            (w) => w.id === draft.workspaceId && w.read && w.deliver && w.continuous,
          ) &&
          !/(?:只|仅)(?:执行|交办|做|发|跑|运行)?一[次遍]|单次|(?:不|别|关闭|取消|无需)(?:需要|要|用|开)?(?:持续|自动|跟进|追问|目标|goal)|[只仅]需?回复/i.test(
            raw,
          ) &&
          !shortReply.test(draft.body)
        ) {
          const sessionId = draft.sessionId
          await this.goal(callerId, turn, { sessionId, action: 'get' })
          if (this.config().revision !== draft.revision) throw Error('权限已变化，未启动目标')
          const receipt = await this.goal(
            callerId,
            turn,
            { sessionId, action: 'create', objective: draft.body },
            true,
          )
          if ('taskId' in receipt) {
            if (slot) slot.taskId = receipt.taskId
            else turn.taskId = receipt.taskId
          }
          return {
            ...receipt,
            target: draft.target,
            item,
            state: 'tracking',
            notice: '已创建原生目标并跟踪，未重复交办。',
          }
        }
        // Accepting an existing draft keeps it available until the send is registered.
        if (replacedId) draft.id = replacedId
        ref = await this.dispatch(draft, { automatic: !replacedId, slot })
        if (slot && !slot.sessionId) slot.createdId = ref.sessionId
        if (draft.kind === 'task') {
          if (slot) slot.taskId = draft.id
          else turn.taskId = draft.id
        }
      }
      if (draft.kind === 'write') {
        this.transient.set(draft.id, draft)
        await this.submit(draft.id)
      }
      return {
        ...ref,
        item,
        ...(images && { imageCount: images.length }),
        state: draft.kind === 'task' ? 'tracking' : draft.kind === 'message' ? 'sent' : 'saved',
        ...(draft.kind === 'task' ? { taskId: draft.id } : {}),
        target: draft.target,
        executed: true,
        notice:
          draft.kind === 'write'
            ? '记忆已保存，可用搜索工具核对'
            : draft.kind === 'task'
              ? '已投递并跟踪，反馈方式为' +
                (draft.reportMode ?? config.settings.reportMode ?? 'active') +
                '，请查任务核对结果'
              : '已提交单次消息，尚未核对回复',
      }
    }
    if (draft.kind === 'task' || draft.kind === 'message') {
      if (this.saving || this.config().revision !== draft.revision) throw Error('权限已变化')
      await this.store.put(draft.id, { kind: 'deliveryDraft', draft })
      if (replacedId) await this.removeDraft(replacedId)
    } else this.transient.set(draft.id, draft)
    const canFollowUp =
      config.settings.mode === 'unrestricted' &&
      turn &&
      (draft.kind === 'task' || draft.kind === 'message') &&
      draft.sessionId &&
      this.soleDraft(callerId)?.id === draft.id &&
      turn.text.includes(draft.body)
    if (canFollowUp) turn.pendingDelivery = draft.id
    return {
      id: draft.id,
      executed: false,
      state: 'pending_confirmation',
      target: draft.target,
      ...(images && { imageCount: images.length }),
      notice: canFollowUp
        ? '仅生成草稿。说明目标和原文，用户下一轮可说「直接帮我问」或在任务页确认。'
        : needsReview
          ? '仅生成草稿。涉及敏感记忆，请在「任务」页核对后确认写入。'
          : '仅生成草稿。请用户打开私人助理的「任务」页核对目标和内容后确认。',
    }
  }

  async dismiss(key: string) {
    if (this.submitting.has(key)) throw Error('正在提交，请先核对处理结果')
    await this.removeDraft(key)
    return this.snapshot()
  }

  async submit(key: string) {
    const draft = this.pendingDrafts().get(key)
    if (!draft) throw Error('草稿已失效，请刷新')
    if (draft.kind === 'project') {
      await this.launch(draft)
      return this.snapshot()
    }
    if (draft.kind === 'write' || draft.kind === 'forget') {
      const { settings, revision } = this.config()
      const note = draft.noteId ? this.read(draft.noteId) : undefined
      if (
        draft.revision !== revision ||
        note?.title !== draft.previousTitle ||
        note?.text !== draft.previous ||
        JSON.stringify(note?.entry) !== JSON.stringify(draft.previousEntry)
      )
        throw Error('资料已变化，请重新提出')
      if (draft.kind === 'write' && draft.entry) {
        if (!this.visibleEntry(draft.entry)) throw Error('关联项目授权已变化')
        const source = settings.sources.find((s) => s.id === draft.source)
        if (!source) throw Error('资料目录已移除')
        writeRecord(source, draft.title, draft.body, draft.entry, note)
      } else if (draft.kind === 'write')
        this.memory.write(settings.sources, draft.source, draft.title, draft.body, draft.noteId)
      else if (note?.entry)
        forgetRecord(settings.sources.find((s) => s.id === note.source)!, note as RecordNote)
      else this.memory.forget(settings.sources, draft.noteId)
      this.transient.delete(key)
      return this.snapshot()
    }
    if (draft.kind === 'schedule') {
      await this.submitPlan(draft)
      return this.snapshot()
    }
    await this.dispatch(draft)
    return this.snapshot()
  }

  private async dispatch(
    draft: Extract<Draft, { kind: 'message' | 'task' }>,
    {
      automatic,
      unchanged,
      slot,
    }: { automatic?: boolean; unchanged?: () => boolean; slot?: DeliverySlot } = {},
  ) {
    const key = draft.id
    const { workspaceId, sessionId, callerId, body } = draft
    const target = await this.target(workspaceId, sessionId)
    if (
      target !== draft.target ||
      this.config().revision !== draft.revision ||
      (!automatic && !this.pendingDrafts().has(key))
    )
      throw Error('授权或目标已变化，请重新提出')
    if (this.submitting.has(key)) throw Error('正在提交，请勿重复确认')
    const { lock, busy, active: isActive } = this.dispatchScope(workspaceId, sessionId)
    if (this.dispatching.has(lock)) {
      await this.removeDraft(key)
      throw Error('该工作区正在投递，本次冲突请求已作废，请先核对任务清单')
    }
    this.dispatching.add(lock)
    this.submitting.add(key)
    const track = draft.kind === 'task'
    const mode = draft.reportMode ?? this.config().settings.reportMode ?? 'active'
    let previousTaskId: string | undefined
    const pending = this.store.get(key)
    const beforeSend = async (ref: { sessionId: string; messageId: string }) => {
      // Replace the draft at the same key before enqueue. A lost response
      // must never leave both a confirmable draft and a tracked task.
      if (track)
        await this.store.put(key, {
          kind: 'task',
          id: key,
          callerId,
          workspaceId,
          ...ref,
          title:
            draft.brief?.trim() && !sensitive.test(draft.brief) && !draft.brief.trim().startsWith('@/')
              ? draft.brief.trim().slice(0, 64)
              : draft.title.startsWith('@/')
                ? '附件任务'
                : draft.title,
          previousTaskId,
          nudgeAllowed:
            !draft.noFollow && !noFollow.test(body) && draft.budget?.automatic !== 0 && mode !== 'board',
          follow: draft.noFollow ? undefined : startFollow(body, this.config().settings, draft.budget),
          brief: draft.brief?.trim().slice(0, 120),
          reportMode: mode,
          aiPending: mode === 'card' && this.config().settings.autoSummary === true,
          status: 'pending',
          detail: '已登记，等待投递回执',
          updatedAt: Date.now(),
        })
      else if (pending?.kind === 'deliveryDraft') await this.store.delete(key)
      if (this.config().revision !== draft.revision) throw Error('授权已变化，未发送')
    }
    let dispatched = false
    const onDispatch = () => {
      if (unchanged && !unchanged()) throw Error('执行现场已变化，未追加总结请求')
      if (this.config().revision !== draft.revision) throw Error('授权已变化，未发送')
      dispatched = true
      // The point of no automatic retry. A lost reply after this point needs reconciliation.
      this.transient.delete(key)
    }
    const message =
      track && !/[只仅]需?回复/.test(body) && !shortReply.test(body)
        ? body +
          '\n取得阶段结果或遇到阻塞时，首行用一句话说明进展。同一操作反复返回相同结果时停止重复并说明原因。结束时给出结论、未完成项，另起一行写「依据：」并附实际结果或可核对的产物。只在本会话回复，系统负责通知发起人。'
        : body
    try {
      if (track && (await this.directory()).sessions.some(busy))
        throw Error('该工作区有普通会话正忙，请待其结束后再交办')
      const tasks = await this.tasks()
      const active = tasks.find(isActive)
      if (active) {
        if (slot) slot.blockedBy = active.id
        throw Error('工作区已有执行中或送达待核对的任务，未发送，请查看原任务 ' + active.id)
      }
      if (sessionId)
        previousTaskId = tasks.find(
          (t) => t.callerId === callerId && t.workspaceId === workspaceId && t.sessionId === sessionId,
        )?.id
      if (this.config().revision !== draft.revision || (!automatic && !this.pendingDrafts().has(key)))
        throw Error('授权已变化，未发送')
      const ref = await this.transport.send({
        callerId,
        workspaceId,
        sessionId,
        title: sessionId ? draft.title : newSessionTitle(draft),
        message,
        images: draft.images,
        beforeSend,
        onDispatch,
      })
      await this.removeDraft(key)
      return ref
    } catch (error) {
      // Delivery calls onDispatch after its last busy/ownership check, immediately before enqueue.
      if (!dispatched && this.store.get(key)?.kind !== 'deliveryDraft') {
        if (pending?.kind === 'deliveryDraft' && this.config().revision === draft.revision)
          await this.store.put(key, pending)
        else if (track && this.store.get(key)?.kind === 'task') await this.store.delete(key)
      }
      throw error
    } finally {
      this.dispatching.delete(lock)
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
        reportStatus: row.reportStatus,
        inReport: !!row.wake || (row.chatPending && !!row.reportMode && row.reportMode !== 'card'),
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
      return row.receipt === receipt ? acknowledge(row) : row
    })
    return true
  }
  nextReportTime() {
    let due = Infinity
    const now = Date.now()
    for (const [, row] of this.store.entries()) {
      if (
        row.kind === 'task' &&
        row.goal?.deadline &&
        row.goal.deadline > now &&
        !row.ended &&
        !finished(row.status)
      )
        due = Math.min(due, row.goal.deadline)
      if (row.kind === 'task' && row.chatPending && row.reportAt !== undefined && this.canAccess(row, true)) {
        const at = reminderTime(row, this.config().settings.quietHours, now)
        if (at !== undefined && at > now) due = Math.min(due, at)
      }
    }
    return due
  }

  async manageSessions(turn: OwnerTurn, input: unknown) {
    const { action, workspaceId, sessionIds, itemIds } = sessionRequest.parse(input)
    const { revision, settings } = this.config()
    const grant = settings.workspaces.find((w) => w.id === workspaceId)
    if (!grant?.read) throw Error('该工作区不可读，请核对工作区完整 ID 和「允许阅读」授权')
    const preview = action === 'preview' ? sessionPreview(turn.text) : undefined
    const plan = turn.confirmedSessions
    if (action !== 'list') {
      if (turn.consumed) throw Error('本轮已处理，请核对回执，勿重复提交')
      if (!grant.deliver) throw Error('当前工作区仅可阅读，管理会话需要「允许管理」')
      if (settings.mode !== 'unrestricted') throw Error('当前执行方式不允许管理会话，需要「无限制模式」')
      if (plan) {
        if (plan.revision !== revision) throw Error('设置或权限已变化，请重新预览')
        if (
          action !== plan.action ||
          workspaceId !== plan.workspaceId ||
          sessionIds?.length !== plan.sessionIds.length ||
          !sessionIds.every((id) => plan.sessionIds.includes(id))
        )
          throw Error('操作或目标与上轮预览不一致，不能更换、增减会话或清理排队消息')
      } else if (action === 'preview' ? !preview : !sessionIntent(turn.text, action)) {
        const label = { archive: '归档会话', restore: '取消归档', remove: '清理指定排队消息', preview: '预览会话操作' }
        throw Error('未执行。引用仅作背景，未收到' + label[action] + '的明确指令。请回答当前问题，不要重试或排查配置。')
      }
      if (!sessionIds || (action === 'remove' && !itemIds)) throw Error('请明确指定会话和待移除消息的完整 ID')
      for (const id of sessionIds) {
        const seen = turn.sessions?.get(id)
        if (seen?.revision !== revision || seen.workspaceId !== workspaceId)
          throw Error('先在本轮 list 核对会话')
      }
      if (plan) turn.consumed = true
    }
    if (preview) {
      if (turn.sessionPlan) {
        turn.consumed = true
        throw Error('本轮有多份预览，清单已失效。停止调用工具，告知用户需另发预览要求，将所选会话合并为一次预览。')
      }
      // Reserve the preview before I/O. Even an empty batch counts toward the one-preview rule.
      turn.sessionPlan = { action: preview, workspaceId, revision, sessionIds: [] }
    }
    const check = () => {
      if (this.saving || revision !== this.config().revision) throw Error('权限已变化，请重新查询')
    }
    const list = (await this.transport.list(true)).sessions.filter(
      (s) => s.workspaceId === workspaceId && !s.assistant && s.id !== settings.main,
    )
    check()
    const targets = action === 'list' ? list.map((s) => s.id) : sessionIds!
    const results = []
    const remaining = new Set(itemIds)
    if (
      action === 'remove' &&
      itemIds!.some((key) => !targets.some((id) => turn.sessions!.get(id)?.items.has(key)))
    )
      throw Error('只可清理本轮核对过的排队消息')
    const ready: string[] = []
    for (const id of targets) {
      const session = list.find((s) => s.id === id)
      const removed: string[] = []
      const lock = this.dispatchScope(workspaceId, id).lock
      let locked = false
      try {
        if (!session) throw Error('会话已不可用')
        if (action === 'list') turn.sessions?.delete(id)
        const archived = !!session.archived
        if (action !== 'list') {
          if (this.dispatching.has(lock)) throw Error('有交办或会话操作正在进行')
          this.dispatching.add(lock)
          locked = true
        }
        const pending = () =>
          [...this.store.entries()].some(
            ([, t]) => t.kind === 'task' && t.sessionId === id && this.tracking(t),
          )
        const inspect = async () => {
          check()
          const state = await this.transport.sessionQueue(id)
          check()
          if (!this.transport.contains(workspaceId, id, archived))
            throw Error('会话已移出工作区或归档状态已变化')
          if (action !== 'list') {
            if (archived !== turn.sessions!.get(id)!.archived) throw Error('会话归档状态已变化，请重新核对')
            if (state.busy || session.busy || pending()) throw Error('正在运行、等待输入或仍有任务跟踪')
          }
          return state
        }
        let state = await inspect()
        if (action === 'list') {
          turn.sessions ??= new Map()
          turn.sessions.set(id, {
            workspaceId,
            revision,
            archived,
            items: new Map(state.queue.map((q) => [q.id, q.stamp])),
          })
          results.push({
            id,
            title: session.title,
            archived,
            busy: state.busy || session.busy,
            tracking: pending(),
            queue: state.queue.map(({ id, text }) => ({ id, text })),
          })
          continue
        }
        if (action === 'remove') {
          const seen = turn.sessions!.get(id)!
          const prior = turn.previousSessions?.get(id)
          const recent = /刚才|上次|之前|上一批|那批/.test(sessionInstruction(turn.text))
          for (const key of itemIds!) {
            if (!seen.items.has(key)) continue
            remaining.delete(key)
            const stamp = seen.items.get(key)
            if (
              recent &&
              (prior?.revision !== revision ||
                prior.workspaceId !== workspaceId ||
                prior.items.get(key) !== stamp)
            )
              throw Error('该消息不在上一轮核对的原队列中')
            if (!state.queue.some((q) => q.id === key && q.stamp === stamp))
              throw Error('队列项已变化，请重新核对')
            check()
            await this.transport.removeQueued(id, key)
            removed.push(key)
            state = await inspect()
          }
          if (!removed.length) throw Error('没有匹配的指定排队消息')
        } else {
          const restore = (preview ?? action) === 'restore'
          if (archived !== restore) throw Error('已处于目标状态')
          if (state.queue.length) throw Error('仍有 ' + state.queue.length + ' 条排队消息，未清理')
          check()
          if (preview) {
            ready.push(id)
            results.push({
              id,
              title: session.title,
              action,
              plannedAction: preview,
              archived,
              ready: true,
              executed: false,
              notice: restore ? '当前已归档，可恢复，尚未恢复' : '当前可归档，尚未归档',
            })
            continue
          }
          await this.transport.archive(id, restore)
        }
        results.push({ id, executed: true, removed, queued: state.queue.length })
      } catch (error) {
        results.push({
          id,
          executed: false,
          removed,
          ...(preview ? { action, plannedAction: preview, ready: false, title: session?.title } : {}),
          reason: error instanceof Error ? error.message : String(error),
        })
      } finally {
        if (locked) this.dispatching.delete(lock)
      }
    }
    check()
    if (preview && !turn.consumed) turn.sessionPlan!.sessionIds = ready
    if (action === 'remove' && remaining.size) results.push({ executed: false, unmatched: [...remaining] })
    return results
  }

  private tracking(row: Task) {
    return (
      (!finished(row.status) && !row.ended) ||
      row.chatPending ||
      row.wake ||
      (row.status !== 'closed' && row.aiPending && row.receipt)
    )
  }
  watching(sessionId?: string) {
    for (const [, row] of this.store.entries()) {
      if (
        row.kind === 'task' &&
        this.tracking(row) &&
        (!sessionId ||
          sessionId === row.sessionId ||
          (sessionId === row.callerId && (row.wake || row.chatPending))) &&
        this.canAccess(row)
      )
        return true
    }
    return false
  }
  private checking = new Map<string, Promise<Observed>>()
  private async reconcile(row: Task, revision: number): Promise<Observed> {
    if (finished(row.status) || row.ended || this.expiring.has(row.id)) return row
    const readProgress = this.config().settings.workspaces.some((w) => w.id === row.workspaceId && w.read)
    let result
    try {
      if (row.goal) {
        if (!readProgress) return row
        const current = await this.transport.goal({ sessionId: row.sessionId, action: 'get' }, () => {
          if (!this.canAccess(row, true)) throw Error('目标授权已变化')
        })
        const progress = goalProgress(row.goal, current)
        // DSH disarms on agent/error before the watcher can see the failure.
        if (current?.phase === 'active' && current.activation === 'disarmed' && !row.goal.budgetPaused) {
          const stall = await this.transport.goalStall(row.sessionId, row.goal, 'disarmed')
          if (stall) progress.detail = stall.reason + progress.detail
        }
        const pending =
          current && progress.status === 'running'
            ? await this.transport.goalWait(row.sessionId, current)
            : undefined
        result = {
          waiting: undefined,
          missingEvidence: undefined,
          progress: undefined,
          answered: undefined,
          ended: undefined,
          ...(pending ?? progress),
        }
      } else result = await this.transport.inspect(row.sessionId, row.messageId, readProgress)
    } catch {
      return { ...row, syncError: '无法读取目标会话，显示上次状态。请稍后刷新。' }
    }
    const { progress, missingEvidence, waiting, ...update } = result
    const waitingSince = waiting
      ? ((row.detail === update.detail ? row.waitingSince : undefined) ?? Date.now())
      : undefined
    if (this.config().revision !== revision || !this.transport.contains(row.workspaceId, row.sessionId))
      return row
    if (row.follow && missingEvidence && update.answered && update.ended && this.canFollow(row)) {
      const reason = stopReason(row.follow, update.detail, this.config().settings.followUp)
      if (!reason) return { ...row, evidence: update.detail, detail: '执行方未附验证依据，等待补问' }
      update.detail += '\n' + reason
    }
    if (row.follow?.previous && (update.ended || finished(update.status)))
      update.detail += '\n此前的答复\n' + row.follow.previous
    const live =
      !row.goal && ['running', 'blocked'].includes(update.status)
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
      row.waitingSince !== waitingSince ||
      row.detail !== update.detail ||
      row.status !== update.status ||
      row.repeat !== repeat ||
      row.answered !== update.answered ||
      row.ended !== update.ended
    ) {
      task = await this.changeTask(row.id, (current) => {
        if (
          finished(current.status) ||
          current.messageId !== row.messageId ||
          current.goal?.revision !== row.goal?.revision ||
          this.expiring.has(row.id) ||
          current.goal?.budgetPaused !== row.goal?.budgetPaused ||
          current.goal?.pauseReason !== row.goal?.pauseReason ||
          this.config().revision !== revision ||
          !this.transport.contains(row.workspaceId, row.sessionId)
        )
          return current
        const report =
          current.reportMode !== 'board' &&
          !(current.reportMode === 'errors' && update.status === 'completed') &&
          current.feedback !== 'brief' &&
          !(current.feedback === 'auto' && update.status === 'completed')
        // Learning that an old turn ended changes availability, not its receipt.
        if (
          current.status === 'review' &&
          update.status === 'review' &&
          current.detail === update.detail &&
          current.answered === update.answered
        )
          return { ...current, ended: update.ended }
        // A pre-upgrade review may already be read. Enrich it without a new receipt.
        if (
          current.status === 'review' &&
          update.answered &&
          current.detail === update.detail &&
          current.receipt
        ) {
          const enriched = {
            ...current,
            ended: update.ended,
            answered: true as const,
            chatPending: report && !current.wake && !current.reportStatus,
          }
          return current.seen === current.receipt ? archiveReadResult(enriched) : enriched
        }
        const notify =
          readProgress &&
          (warning ||
            ['completed', 'partial', 'cancelled', 'failed', 'review', 'blocked'].includes(update.status))
        const urgent =
          update.status === 'failed' ||
          update.status === 'cancelled' ||
          needsDecision({ status: update.status, answered: update.answered, warning })
        const proactive =
          current.reportMode && ['active', 'errors', 'daily', 'digest'].includes(current.reportMode)
        const settings = this.config().settings
        const receipt = notify ? (current.receipt ?? 0) + 1 : current.receipt
        return {
          ...current,
          ...update,
          waitingSince,
          answered: update.answered,
          ended: update.ended,
          chatPending: Boolean(
            report &&
            notify &&
            (update.answered ||
              finished(update.status) ||
              (proactive && (urgent || update.status === 'review'))),
          ),
          reportAt:
            proactive && notify && report
              ? reportTime(
                  current.reportMode,
                  urgent,
                  settings.reportDelay ?? 15,
                  settings.briefing?.time ?? '09:00',
                  settings.digest,
                )
              : undefined,
          wake: undefined,
          reportStatus: undefined,
          retryCount: undefined,
          ai: undefined,
          receipt,
          quiet: !report,
          seen: notify ? current.seen : receipt,
          warning,
          repeat,
          updatedAt: Date.now(),
        }
      })
    }
    // Elapsed time changes the display only. Do not create a new receipt or wake the caller again.
    const longWait = task.waitingSince !== undefined && Date.now() - task.waitingSince >= 15 * 60000
    return {
      ...task,
      live,
      detail: longWait ? task.detail + '，已等待至少 15 分钟。请在目标会话处理。' : progress || task.detail,
    }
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

  private canManageTask(task: Task) {
    const { settings } = this.config()
    return (
      settings.mode === 'unrestricted' &&
      settings.workspaces.some((w) => w.id === task.workspaceId && w.read && w.deliver) &&
      this.transport.contains(task.workspaceId, task.sessionId)
    )
  }

  private boardActions(task: Task) {
    const { hidden, unread } = receiptFlags(task, this.config().settings.autoHide)
    const actions = unread ? ['read'] : []
    if (task.status === 'review') actions.push('close')
    if (finished(task.status)) actions.push(hidden ? 'restore' : 'archive')
    return actions
  }

  async taskHistory(turn?: OwnerTurn) {
    const tasks = await this.tasks()
    const {
      revision,
      settings: { autoHide },
    } = this.config()
    const rows = new Map<string, Observed>()
    if (turn) turn.board = { revision, rows }
    return tasks.map(({ chatPending, aiPending, ...task }) => {
      if (turn?.text.trim() && !task.syncError && this.canManageTask(task)) rows.set(task.id, task)
      return {
        ...task,
        ...receiptFlags(task, autoHide),
        ...(rows.has(task.id) && { actions: this.boardActions(task) }),
      }
    })
  }

  async manageTask(turn: OwnerTurn, input: unknown) {
    const { taskId, action } = z
      .object({ taskId: id, action: z.enum(['read', 'archive', 'restore', 'close']) })
      .parse(input)
    if (this.config().settings.mode !== 'unrestricted' || !turn.text.trim())
      throw Error('仅无限制模式下的用户轮次可管理任务')
    const board = turn.board
    const original = board?.rows.get(taskId)
    if (!board || !original) throw Error('请先用 assistant_tasks 查询本轮允许管理的任务')
    const check = (row: Task) => {
      if (this.saving || this.config().revision !== board.revision || !this.canManageTask(row))
        throw Error('管理授权已变化，请重新查询')
      if (
        row.status !== original.status ||
        row.receipt !== original.receipt ||
        row.seen !== original.seen ||
        row.answered !== original.answered ||
        row.ended !== original.ended ||
        row.hidden !== original.hidden
      )
        throw Error('任务已变化，请重新查询最新回执')
      if (!this.boardActions(row).includes(action)) throw Error('该任务当前不支持此操作，请重新查询')
    }
    const latest = (await this.tasks()).find((t) => t.id === taskId)
    if (!latest || latest.syncError) throw Error('无法同步目标任务，未修改看板')
    check(latest)
    if (
      (action === 'close' || (action === 'read' && latest.status === 'review' && latest.answered)) &&
      !(await this.transport.idleForReview(latest.sessionId))
    )
      throw Error('仅可结束已确认空闲且无排队消息的会话跟踪')
    const updated = await this.changeTask(taskId, (current) => {
      check(current)
      switch (action) {
        case 'read':
          return acknowledge(current)
        case 'close':
          return { ...endTracking(current), updatedAt: Date.now() }
        case 'archive':
          return { ...acknowledge(current), hidden: true }
        case 'restore':
          return { ...current, hidden: false }
      }
    })
    board.rows.delete(taskId)
    return {
      executed: true,
      taskId,
      action,
      status: updated.status,
      ...receiptFlags(updated, this.config().settings.autoHide),
      notice: '仅更新任务看板。未停止会话、重发任务或验收产物。',
    }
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
    const targets = new Map(rows.filter((s) => s.read).map((s) => [s.id, s.title || '未命名会话']))
    const tasks = (await this.tasks())
      .map((t) => ({
        id: t.id,
        panelTarget:
          t.callerId === callerId || t.sessionId === callerId ? targets.get(t.sessionId) : undefined,
        title: t.title,
        sessionId: t.sessionId,
        status: t.status,
        workspace: workspaces.find((w) => w.id === t.workspaceId)?.name,
        live: t.live,
        answered: t.answered,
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
        if (task?.kind !== 'task' || (!task.reportStatus && !task.answered && !finished(task.status)))
          return []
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
      compact,
      main: settings.main,
      focus,
      tasks,
      messages,
      reminders: callerId === settings.main ? this.reminders(Date.now(), true) : [],
      reports: results.filter((r) => r.unread && !r.inReport && r.reportStatus !== 'spoken'),
      drafts: this.pendingDrafts().size,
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
  private patrolRecord() {
    const row = this.store.get('patrol')
    if (row && row.kind !== 'patrol') throw Error('巡查记录类型不匹配')
    return row
  }
  private async prunePatrol() {
    const row = this.patrolRecord()
    if (!row) return
    const { settings } = this.config()
    if (!settings.patrol) {
      await this.store.delete('patrol')
      return
    }
    const keep = (r: { workspaceId: string; sessionId: string }) =>
      selected(settings, r.workspaceId) && this.transport.contains(r.workspaceId, r.sessionId)
    if (!row.scans.every(keep))
      await this.store.put('patrol', { ...row, scans: row.scans.filter(keep), items: row.items.filter(keep) })
  }
  reminders(now = Date.now(), notify = false) {
    const { settings } = this.config()
    const p = settings.patrol
    if (!p) return []
    return (this.patrolRecord()?.items ?? [])
      .filter((item) => {
        if (
          !selected(settings, item.workspaceId) ||
          !this.transport.contains(item.workspaceId, item.sessionId) ||
          !eligible(item, p, now)
        )
          return false
        if (!notify) return true
        return (
          item.notified !== undefined &&
          now >= item.notified &&
          now - item.notified < day &&
          !quiet(item, settings, now)
        )
      })
      .sort((a, b) => Number(urgent(b)) - Number(urgent(a)) || a.at - b.at)
  }
  async reminder(input: unknown, now = Date.now()) {
    const req = z.object({ id, action: z.enum(['snooze', 'ignore', 'mute']) }).parse(input)
    const row = this.patrolRecord()
    if (!row || !this.reminders(now).some((i) => i.id === req.id)) throw Error('提醒已变化或不可见')
    const interval = this.config().settings.patrol!.repeatDays
    const patch =
      req.action === 'mute'
        ? { muted: true }
        : {
            until: now + (req.action === 'snooze' ? 1 : interval) * day,
            notified: undefined,
            requested: req.action === 'snooze',
          }
    await this.store.put('patrol', {
      ...row,
      items: row.items.map((i) => (i.id === req.id ? { ...i, ...patch } : i)),
    })
  }

  private async patrolNudge(
    sessionId: string,
    status: Awaited<ReturnType<Delivery['status']>>,
    now: number,
    revision: number,
  ) {
    const { settings } = this.config()
    if (
      !settings.patrol?.nudge ||
      settings.mode !== 'unrestricted' ||
      onHold(status) ||
      status.pending.length ||
      quietUntil({ status: 'pending' }, settings.quietHours, now)
    )
      return
    const valid = (row: Task) =>
      row.sessionId === sessionId &&
      row.status === 'running' &&
      !row.ended &&
      !row.goal &&
      row.nudgeAllowed &&
      !row.nudge &&
      !row.follow?.stopped &&
      (!row.follow?.deadline || now < row.follow.deadline) &&
      this.canFollow(row) &&
      selected(settings, row.workspaceId)
    const task = [...this.store.entries()]
      .map(([, row]) => row)
      .find((row): row is Task => row.kind === 'task' && !!valid(row))
    if (!task) return
    const current = () => !this.saving && this.config().revision === revision && this.canFollow(task)
    const live = await this.transport.live(sessionId, task.messageId)
    if (
      !current() ||
      !live?.alert ||
      live.stopping ||
      !live.ref ||
      this.guards.get(task.id)?.muted === live.repeatStart
    )
      return
    // Reserve before steering. A restart or a lost acknowledgement must never send a second nudge.
    let reserved = false
    await this.changeTask(task.id, (row) => {
      if (!current() || row.messageId !== task.messageId || !valid(row)) return row
      reserved = true
      return { ...row, nudge: 'attempted' }
    })
    if (!reserved) return
    try {
      await this.transport.control(
        live.ref,
        'report',
        () => {
          const row = this.store.get(task.id)
          return (
            current() &&
            row?.kind === 'task' &&
            row.status === 'running' &&
            !row.ended &&
            row.messageId === task.messageId
          )
        },
        task.callerId,
      )
    } catch (error) {
      console.warn('本轮未能确认催汇报，不重复投递', task.id, error)
      return
    }
    await this.changeTask(task.id, (row) => ({ ...row, nudge: 'queued' }))
  }

  private patrolling = false
  async patrol(date = new Date(), full = false) {
    const { settings, revision } = this.config()
    const p = settings.patrol
    if (!p || this.saving || this.patrolling) {
      if (full) throw Error(!p ? '请先在设置中开启主动巡查' : '正在巡查或保存设置，请稍后再试')
      return
    }
    this.patrolling = true
    try {
      const now = date.getTime()
      const prior = this.patrolRecord()
      const regular = scheduled(p, date, prior?.last)
      const current = () => !this.saving && this.config().revision === revision
      const { sessions } = await this.transport.list()
      const next: PatrolRecord = {
        kind: 'patrol',
        scans: [],
        items: [],
        last: regular ? now : prior?.last,
        failed: prior?.failed ?? false,
        unavailable: 0,
      }
      const batch: Item[] = []
      const activeRows = () =>
        current() && next.scans.every((s) => this.transport.contains(s.workspaceId, s.sessionId))
      for (const s of sessions) {
        if (!current()) return
        if (!selected(settings, s.workspaceId) || !this.transport.contains(s.workspaceId, s.id)) continue
        const matches = (x: { sessionId: string; workspaceId: string }) =>
          x.sessionId === s.id && x.workspaceId === s.workspaceId
        const prev = prior?.scans.find(matches)
        const old = prior?.items.filter(matches) ?? []
        const version = JSON.stringify([s.updatedAt, s.busy])
        const changed =
          full ||
          !prev ||
          prev.version !== version ||
          (!prev.unavailable && s.busy) ||
          (regular && (s.updatedAt === undefined || !!prev.unavailable))
        if (prev?.unavailable && !changed) {
          next.unavailable++
          next.scans.push(prev)
          next.items.push(...old)
          continue
        }
        let items = old.map((item) => ({ ...item }))
        let through = prev?.through
        let dirty = !!prev?.dirty || changed
        if (changed) {
          try {
            const status = await this.transport.status(s.id)
            if (!current()) return
            const live = status.running ? await this.transport.live?.(s.id) : undefined
            items = extract(s, status, old, now, live?.alert ? live.activity : undefined, through)
            const last = status.instructions.at(-1)
            if (last && (through === undefined || last.seq > through)) through = last.seq
            if (
              live?.alert &&
              current() &&
              !items.some((i) => i.type === '异常' && (i.muted || (i.until ?? 0) > now))
            )
              await this.patrolNudge(s.id, status, now, revision)
          } catch {
            if (!prev) console.warn('首次巡查无法核对会话', s.id)
            next.unavailable++
            next.scans.push({
              workspaceId: s.workspaceId,
              sessionId: s.id,
              version,
              through,
              dirty: true,
              unavailable: true,
            })
            next.items.push(...items)
            continue
          }
        }
        if (!this.transport.contains(s.workspaceId, s.id)) continue
        const freshIssue = items.some(
          (i) => urgent(i) && eligible(i, p, now) && !old.some((o) => o.id === i.id && o.at === i.at),
        )
        if (full || (dirty && (regular || freshIssue))) {
          batch.push(...items.filter((i) => !i.paused && !i.shelved && !i.muted && (i.until ?? 0) <= now))
          dirty = false
        }
        for (const item of items) {
          if (!eligible(item, p, now)) continue
          if (
            (item.type === '建议' && !item.requested) ||
            (!urgent(item) && !regular && !full && !item.until && !item.deferred)
          )
            continue
          if (item.notified !== undefined && now - item.notified < p.repeatDays * day) continue
          const resume = quiet(item, settings, now)
          if (resume) {
            item.deferred = resume
            continue
          }
          delete item.requested
          delete item.deferred
          item.notified = now
          delete item.until
        }
        next.items.push(...items)
        next.scans.push({ sessionId: s.id, workspaceId: s.workspaceId, version, through, dirty })
      }
      if (!activeRows()) return
      if (batch.length) {
        try {
          await evaluate(batch, this.generate, now)
          next.failed = false
        } catch {
          next.failed = true
        }
      }
      if (!activeRows()) return
      // Inline actions are allowed during a slow model call. Never undo an owner's decision.
      const latest = this.patrolRecord()
      for (const item of next.items) {
        const saved = latest?.items.find((i) => i.id === item.id)
        if (saved && (saved.muted || (saved.until ?? 0) > now)) {
          item.muted = saved.muted
          item.until = saved.until
          item.notified = saved.notified
          item.requested = saved.requested
        }
      }
      const normalized = patrolRecord.parse(next)
      if (JSON.stringify(normalized) !== JSON.stringify(latest)) await this.store.put('patrol', normalized)
    } finally {
      this.patrolling = false
    }
  }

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
    let plans: Awaited<ReturnType<Assistant['plans']>> = []
    let planError: string | undefined
    const planRevision = this.config().revision
    if (this.transport.scheduler && this.config().settings.workspaces.some((w) => w.read && w.deliver)) {
      try {
        plans = await this.plans(directory)
      } catch {
        planError = '无法读取原生自动化任务，请检查 DSH 服务后刷新'
      }
    }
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
      plans: revision === planRevision ? plans : [],
      planError,
      patrol: settings.patrol
        ? {
            timeZone: zone(),
            items: this.reminders(),
            last: this.patrolRecord()?.last,
            failed: this.patrolRecord()?.failed,
            unavailable: this.patrolRecord()?.unavailable,
          }
        : undefined,
      briefing: cached ? { text: cached.text, at: cached.at, failed: cached.failed } : undefined,
      pins: this.config().pins ?? [],
      personalDefaults,
      presets,
      settings,
      revision,
      tasks: tasks.map((t) => ({
        ...t,
        questionLimit: t.follow ? questionLimit(t.follow, settings.followUp) : undefined,
        summary: t.syncError ?? summary(t),
        canHide: finished(t.status),
        ...reportProgress(t, settings.quietHours),
        hideAt: hideAt(t, settings.autoHide),
      })),
      drafts: [...this.pendingDrafts().values()],
    }
  }
}

import { reminderTimeText } from './reminder-time.ts'
import { z } from 'zod'
import { clockParts, zone } from './schedule.ts'
import { fingerprint, type Generate } from './briefing.ts'
import { quietUntil, quietHours } from './reporting.ts'
import type { Delivery } from './delivery.ts'

export const day = 86400000
const days = z.number().int().min(1).max(365)
export const patrolSettings = z.object({
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  everyDays: days,
  staleDays: days,
  forgottenDays: days,
  dueHours: z.number().int().min(1).max(720),
  repeatDays: days,
  exclude: z.array(z.string().min(1)),
  nudge: z.boolean(),
})
export type PatrolSettings = z.infer<typeof patrolSettings>
const candidate = z.object({
  id: z.string(),
  workspaceId: z.string(),
  sessionId: z.string(),
  title: z.string(),
  type: z.enum(['临期', '计划', '建议', '停滞', '受阻', '异常']),
  at: z.number(),
  dayOnly: z.boolean().optional(),
  summary: z.string(),
  source: z.string(),
  seq: z.number().optional(),
  deferred: z.number().optional(),
  notified: z.number().optional(),
  until: z.number().optional(),
  muted: z.boolean().optional(),
  requested: z.boolean().optional(),
  paused: z.boolean().optional(),
})
export const patrolRecord = z.object({
  kind: z.literal('patrol'),
  last: z.number().optional(),
  failed: z.boolean(),
  unavailable: z.number(),
  scans: z.array(
    z.object({
      sessionId: z.string(),
      workspaceId: z.string(),
      version: z.string(),
      dirty: z.boolean(),
      unavailable: z.boolean().optional(),
    }),
  ),
  items: z.array(candidate),
})
export type PatrolRecord = z.infer<typeof patrolRecord>
export type Item = z.infer<typeof candidate>
type Session = Awaited<ReturnType<Delivery['list']>>['sessions'][number]
type Status = Awaited<ReturnType<Delivery['status']>>
type Scope = {
  workspaces: { id: string; read?: boolean }[]
  patrol?: PatrolSettings
  quietHours?: z.infer<typeof quietHours>
}
export function selected(settings: Scope, id: string) {
  return (
    !!settings.patrol &&
    !settings.patrol.exclude.includes(id) &&
    settings.workspaces.some((w) => w.id === id && w.read)
  )
}

export function scheduled(p: PatrolSettings, now: Date, last?: number) {
  const at = new Date(now)
  const [h, m] = p.time.split(':').map(Number)
  at.setHours(h, m, 0, 0)
  if (at.getTime() > now.getTime()) return false
  at.setDate(at.getDate() - p.everyDays + 1)
  return last === undefined || last < at.getTime()
}
export function eligible(item: Item, p: PatrolSettings, now: number) {
  if (item.paused || item.muted || (item.until ?? 0) > now) return false
  if (item.type === '计划') return item.at + p.forgottenDays * day <= now
  if (item.type === '停滞') return item.at + p.staleDays * day <= now
  if (item.type === '临期') return item.at - p.dueHours * 3600000 <= now
  return true
}
export function quiet(item: Item, settings: Scope, now: number) {
  const status = item.type === '异常' ? 'failed' : item.type === '受阻' ? 'blocked' : 'pending'
  return quietUntil({ status }, settings.quietHours, now)
}
export function urgent(item: Item) {
  return item.type === '异常' || item.type === '受阻' || item.type === '临期'
}

// Resolve a single deadline against the original message in the DSH host's time zone.
function deadline(text: string, at: number) {
  const date = new Date(at)
  const input = text.replace(/([今明后])([早晚])/g, (_, d, period) =>
    d + '天' + (period === '早' ? '早上' : '晚上'),
  )
  const dates = [...input.matchAll(
    /(?<!\d)(?:([12]\d{3})[-年/])?(\d{1,2})(月|[-/])(\d{1,2})(?:日|号)?(?!\d)|([今明后]天)|(?<![每上])([这本下]?)(?:周|星期)([一二三四五六日天])/g,
  )].filter((match) => {
    // A quantity such as “提交 1/3 的稿子” is not a second date.
    const [raw, year, , sep] = match
    return year || sep !== '/' || !/^\s*的/.test(input.slice(match.index + raw.length))
  })
  if (dates.length !== 1) return
  const [, year, month, , d, relative, week, weekday] = dates[0]
  if (relative) date.setDate(date.getDate() + ['今天', '明天', '后天'].indexOf(relative))
  else if (weekday) {
    const delta = '一二三四五六日'.indexOf(weekday.replace('天', '日')) - (date.getDay() + 6) % 7
    date.setDate(date.getDate() + delta + (week === '下' || (!week && delta < 0) ? 7 : 0))
  } else {
    const nextYear =
      Number(month) < date.getMonth() + 1 ||
      (Number(month) === date.getMonth() + 1 && Number(d) < date.getDate())
    date.setFullYear(year ? Number(year) : date.getFullYear() + Number(nextYear), Number(month) - 1, Number(d))
    if (date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(d)) return
  }
  // Keep the weekday digit out of the hour in e.g. 周一八点.
  const clocks = [...input.replace(dates[0][0], ' ').matchAll(
    /(早上|上午|中午|下午|晚上|凌晨)?\s*(\d+|[一二两三四五六七八九十]+)(?:[:：](\d+)|点(半|\d+|[一二三四五六七八九十]+分)?)/g,
  )]
  if (clocks.length > 1) return
  const clock = clocks[0]
  if (!clock) {
    date.setHours(23, 59, 0, 0)
    return { at: date.getTime(), dayOnly: true }
  }
  const [, period, h, mins, part] = clock
  if (mins && mins.length !== 2) return
  const time = clockParts(period, h, mins ?? part?.replace(/分$/, ''))
  if (!time) return
  date.setHours(time.hour, time.minute, 0, 0)
  if (date.getHours() !== time.hour || date.getMinutes() !== time.minute) return
  return { at: date.getTime(), dayOnly: false }
}

const privateText =
  /密码|密钥|令牌|验证码|身份证|银行卡|凭据|password|secret|api.?key|token|credential|cookie|private key|sk-[\w-]+|\d{11,}/i
const paused = /暂停|暂缓|停止跟进|先不做|不用再?催|不要再?催|别催|不再跟进|先搁置|暂时搁置/
export function onHold(status: Status) {
  return status.goal?.phase === 'paused' || paused.test(status.instructions.at(-1)?.text ?? '')
}

export function extract(session: Session, status: Status, old: Item[], now: number, alert?: string) {
  const { id: sessionId, workspaceId } = session
  const title = privateText.test(session.title) ? '会话' : session.title.slice(0, 70)
  const result: Item[] = []
  const add = (
    type: Item['type'],
    summary: string,
    at: number,
    key: string,
    seq?: number,
    dayOnly?: boolean,
  ) => {
    const id = fingerprint(JSON.stringify([workspaceId, sessionId, type, key]))
    const source = summary.slice(0, 130)
    // A better date parser can turn a previously muted plan into a deadline.
    // Each user instruction produces at most one item within this session.
    const previous = old.find((x) => (seq === undefined ? x.id === id : x.seq === seq && x.source === source))
    const corrected = previous && (previous.type !== type || (type === '临期' && previous.at !== at))
    result.push({
      ...previous,
      id: previous?.id ?? id,
      workspaceId,
      sessionId,
      type,
      seq,
      dayOnly,
      summary: previous && !corrected ? previous.summary : source,
      at: previous && !corrected ? previous.at : at,
      title,
      source,
    })
  }
  if (onHold(status)) return old.filter((i) => i.seq !== undefined).map((item) => ({ ...item, paused: true }))
  old = old.map(({ paused, ...item }) => item)
  const user = status.instructions.at(-1)
  const reply = status.lastReply
  const progress =
    reply && (!user || reply.seq > user.seq)
      ? reply.time
      : (user?.time ?? status.lastActivity ?? session.updatedAt)
  const boundary = status.lastBoundary
  const openTodo = status.todos?.find(
    (t: { status: string }) => t.status === 'pending' || t.status === 'in_progress',
  )
  const goal = status.goal?.phase === 'active' ? status.goal : undefined
  if (status.goal?.phase === 'blocked')
    add('受阻', '原生目标受阻，请核对进度', status.lastActivity ?? now, 'goal-' + status.goal.id)
  else if (status.pending.length)
    add('受阻', '正在等待输入，请核对原会话', status.lastActivity ?? now, 'pending-' + boundary?.seq)
  else if (alert) add('异常', alert, now, 'alert-' + boundary?.seq)
  else if (!status.running && boundary?.outcome === 'error')
    add('异常', '最近一轮执行出错，请核对原因', boundary.time, 'error-' + boundary.seq)
  else if (
    !status.running &&
    reply &&
    (!user || reply.seq > user.seq) &&
    /受阻|被阻塞|无法继续|需要你确认|等待你确认/.test(reply.text)
  )
    add(
      '受阻',
      privateText.test(reply.text) ? '执行方报告遇到阻碍或需要确认' : reply.text,
      reply.time,
      'blocked-' + reply.seq,
    )
  else if ((goal || openTodo || status.running) && progress !== undefined) {
    const text = goal?.objective || openTodo?.content || '仍有未完成的工作'
    add('停滞', privateText.test(text) ? '有未完成的工作' : text, progress, 'progress-' + progress)
  }
  const cancellations: { seq: number; name: string }[] = []
  for (const msg of status.instructions) {
    const { seq, time, text } = msg
    if (
      msg.external ||
      msg.clipped ||
      privateText.test(text) ||
      /[？?]|[「“"]|例如|比如|假设|如果|提醒过|不打算|已经|转述|^>/.test(text)
    )
      continue
    const cancel = /^(?:请)?取消(?:刚才的)?([^，,。！？!?\n]+?)计划(?:[，,。！!]|$)/.exec(text.trim())
    if (cancel) {
      cancellations.push({ seq, name: cancel[1].trim() })
      continue
    }
    if (/取消计划|(?:不用|不需要|不要|取消|不再|无需|别)(?:再)?(?:提交|交付|完成|开会|提醒|安排)/.test(text)) continue
    const due = deadline(text, time)
    const vague = /有空|也许|或许|可能想|想过|想试试|感兴趣|要不哪天/.test(text)
    const plan =
      /过几天|打算|我计划|我得|得研究|准备要|待办|记得|别忘|提醒我|我需要|计划在|下周要|回头要|TODO/i.test(
        text,
      )
    if (vague) add('建议', text, time, 'user-' + seq, seq)
    else if (due !== undefined && /截止|之前|前|到期|提交|交付|提醒|完成|开会|会议|记得/.test(text))
      add('临期', text, due.at, 'user-' + seq, seq, due.dayOnly)
    else if (plan) add('计划', text, time, 'user-' + seq, seq)
  }
  // A reminder must survive unrelated turns after its source leaves the short history window.
  for (const item of old)
    if (item.seq !== undefined && !status.instructions.some((m) => m.seq === item.seq)) result.push(item)
  // A named cancellation can refer to an earlier reminder outside the recent message window.
  for (const { seq, name } of cancellations) {
    if (!name || name === '刚才的') continue
    const matches = result.filter(
      (i) => i.seq !== undefined && i.seq < seq && (i.type === '计划' || i.type === '临期') && i.source.includes(name),
    )
    if (matches.length === 1) result.splice(result.indexOf(matches[0]), 1)
  }
  return result
}
const evaluation = z.object({
  items: z.array(
    z.object({ index: z.number().int().nonnegative(), summary: z.string().trim().min(1).max(160) }),
  ),
})
export async function evaluate(items: Item[], generate: Generate | undefined, now: number) {
  if (!items.length) return
  if (!generate) throw Error('未配置巡查模型')
  const facts = items.map(({ type, source, title, at, dayOnly }, index) => ({
    index,
    type,
    summary: source,
    title,
    at: reminderTimeText(at, dayOnly),
    dayOnly,
  }))
  const response = await generate(JSON.stringify({ now: reminderTimeText(now), timeZone: zone(), facts }), 'patrol')
  const result = evaluation.parse(JSON.parse(response.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')))
  const seen = new Set<number>()
  for (const { index, summary } of result.items) {
    if (!items[index] || seen.has(index) || privateText.test(summary)) throw Error('巡查结果无法核对')
    seen.add(index)
  }
  for (const { index, summary } of result.items) items[index].summary = summary
}

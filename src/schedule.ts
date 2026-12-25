import { z } from 'zod'
import type { ScheduleTiming, ScheduleCatalogEntry } from '@deepseek-ai/dsh-schedule'

const required = z.string().trim().min(1)
export const feedbackMode = z.enum(['auto', 'main', 'brief'])
export const scheduleProposal = z.object({
  kind: z.literal('schedule'),
  action: z.literal('create').optional(),
  feedback: feedbackMode.optional(),
  destination: z.enum(['fixed', 'fresh']).optional(),
  preset: required.optional(),
  workspaceId: required,
  sessionId: z.string(),
  title: required.max(120),
  body: required.max(6000),
  when: required.max(128),
})

export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

// Freeze calendar days at proposal time. Relative delays start at confirmation.
export function resolveWhen(when: string, defaultTime?: string) {
  if (/^(每天|每日)$/.test(when) && defaultTime) return when + ' ' + defaultTime
  return when.replace(/^(今天|明天|后天)/, (day) => {
    const d = new Date()
    d.setDate(d.getDate() + ['今天', '明天', '后天'].indexOf(day))
    return (
      [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-') + ' '
    )
  })
}

function clockNumber(raw: string) {
  const digit = (n: string) => '零一二三四五六七八九'.indexOf(n.replace('两', '二'))
  const [hi, lo] = raw.split('十')
  return String(lo === undefined ? digit(hi) : (hi ? digit(hi) : 1) * 10 + (lo ? digit(lo) : 0))
}

// Scheduled actions validate the entire expression. Patrol only reads a clock from prose.
export function clockParts(period: string | undefined, h: string, minutes?: string) {
  const number = (raw: string) => {
    if (/^\d{1,2}$/.test(raw)) return Number(raw)
    if (/^(?:[一二三四五]?十[一二三四五六七八九]?|[一二两三四五六七八九])$/.test(raw)) return Number(clockNumber(raw))
    return -1
  }
  let hour = number(h)
  const minute = minutes === '半' ? 30 : number(minutes ?? '0')
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || (period && hour > 12)) return
  if (period === '晚上' && hour === 12) return
  if (hour < 12 && ['下午', '晚上', '中午'].includes(period ?? '')) hour += 12
  if (hour === 12 && period === '凌晨') hour = 0
  return { hour, minute }
}

export function timingOf(when: string): ScheduleTiming {
  const value = when
    .replace(/\s/g, '')
    .replace(
      /(每周[一二三四五六日天]|^|[天日上下午晨号])((?:[一二三四五]?十[一二三四五六七八九]?|[一二两三四五六七八九]))(?=点)/g,
      (_, p, n) => p + clockNumber(n),
    )
    .replace(
      /点([一二三四五]?十[一二三四五六七八九]?|[一二三四五六七八九])分$/,
      (_, n) => '点' + clockNumber(n) + '分',
    )
  const delay = /^(每(?:隔)?)?(\d+)(秒钟?|分钟|小时)(后)?$/.exec(value)
  if (delay && !!delay[1] !== !!delay[4]) {
    const seconds = Number(delay[2]) * (delay[3] === '小时' ? 3600 : delay[3] === '分钟' ? 60 : 1)
    if (!Number.isSafeInteger(seconds) || seconds < (delay[1] ? 60 : 1))
      throw Error('倒计时须为正数，重复间隔至少一分钟')
    return delay[1] ? { kind: 'every', every_seconds: seconds } : { kind: 'after', after_seconds: seconds }
  }
  const time_zone = zone()
  const cron = /^cron[：:\s]+(.+)$/i.exec(when)
  if (cron) return { kind: 'cron', cron: { expression: cron[1], time_zone } }
  const match =
    /^(每天|每日|工作日|每个工作日|每周[一二三四五六日天](?:[、,，][一二三四五六日天])*|每月\d{1,2}[号日]|\d{4}-\d\d-\d\d)(早上|上午|中午|下午|晚上|凌晨)?(\d{1,2})(?:[：:](\d\d)|点(?:(半)|([0-5]?\d)分?)?)$/.exec(
      value,
    )
  if (!match) throw Error('时间不明确，请给出如「每天早上8点」「每周一 09:30」「10分钟后」或五字段 Cron')
  const [, rule, period, h, m, half, minutes] = match
  const clock = clockParts(period, h, m ?? minutes ?? half)
  if (!clock) throw Error('时间无效')
  const { hour, minute } = clock
  const time = String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0') + ':00'
  if (rule === '每天' || rule === '每日') return { kind: 'daily', daily: { time, time_zone } }
  if (rule.includes('工作日') || rule.startsWith('每周')) {
    const weekdays = rule.includes('工作日')
      ? [1, 2, 3, 4, 5]
      : rule
          .slice(2)
          .replaceAll('天', '日')
          .split(/[、,，]/)
          .map((d) => '一二三四五六日'.indexOf(d) + 1)
    return { kind: 'weekly', weekly: { time, time_zone, weekdays } }
  }
  if (rule.startsWith('每月'))
    return {
      kind: 'cron',
      cron: { expression: minute + ' ' + hour + ' ' + Number(rule.slice(2, -1)) + ' * *', time_zone },
    }
  return { kind: 'at', at: { date: rule, time, time_zone } }
}

export function scheduleInstruction(text: string, body: string, when: string, edit = false) {
  const request = text.replace(body, '').trim()
  if (!when || !request.includes(when)) return
  const rest = request.replace(when, ' ')
  if (
    !edit &&
    /闹钟|纯提醒|提醒我|不调用模型|如果|假设|假如|比如|例如|示例|讨论|咨询|建议|怎么|如何|能否|可否|能不能|应该|是否|[?？]|别设|别开|别安排|别创建|先别|别建|暂不|先不|不要|不需要|不用|取消|停止|移除|删除|修改|更改|改成|暂停|查看|列出|查询|有哪些|什么时候/u.test(
      rest,
    )
  )
    return
  if (
    /每天|每日(?=\s*(?:[0-9]|早|晚|上|下))|每周|每晚|每月|每隔|隔天|工作日|周末|时区|UTC|GMT|北京时间|纽约|美东|东京|伦敦|明天|今天|后天|[零一二两三四五六七八九十\d]点|\d[：:]\d/iu.test(
      rest,
    )
  )
    return
  const end = request.indexOf(when) + when.length
  if (
    /^\s*(半|刻|[一二三四五六七八九十]+分|早上|上午|下午|晚上|中午|凌晨|\d|:|：\d|到|至|前|左右)/u.test(
      request.slice(end),
    )
  )
    return
  return request
}

export const editPlan = z.object({
  action: z.enum(['pause', 'resume', 'update', 'delete']),
  scheduleId: required,
  when: required.max(128).optional(),
  body: required.max(6000).optional(),
})
export type PlanEdit = z.infer<typeof editPlan> & { version: string | null }

export function editInstruction(text: string, change: z.infer<typeof editPlan>) {
  const verbs = {
    pause: /暂停|停用/,
    resume: /恢复|启用|继续/,
    update: /调整|改|修改|更新/,
    delete: /删除|移除/,
  }
  if (
    !verbs[change.action].test(text) ||
    /不要|暂不|先别|先不|不必|取消|如果|假设|别删|别停|别改|别恢复|别启用|别暂停|不需要|不用|建议|咨询|[?？]|能否|如何|是否|怎么|能不能/.test(
      text,
    )
  )
    return false
  if (change.action !== 'update') return !change.when && !change.body
  return (
    !!(change.when || change.body) &&
    (!change.when || !!scheduleInstruction(text, change.body ?? '', change.when, true)) &&
    (!change.body || text.includes(change.body))
  )
}

export function planRule(row: ScheduleCatalogEntry) {
  switch (row.kind) {
    case 'daily':
      return '每天 ' + row.time.slice(0, 8) + ' ' + row.timeZone
    case 'weekly':
      return (
        '每周' +
        row.weekdays.map((day) => ' 一二三四五六日'[day]).join('、') +
        ' ' +
        row.time.slice(0, 8) +
        ' ' +
        row.timeZone
      )
    case 'cron':
      return 'Cron ' + row.expression + ' ' + row.timeZone
    case 'every':
      return '每 ' + row.everySeconds + ' 秒'
    case 'rrule':
      return row.rrule
    default:
      return '单次 ' + row.scheduledAt
  }
}

export function sameTiming(row: ScheduleCatalogEntry, t: ScheduleTiming) {
  switch (t.kind) {
    case 'daily':
      return (
        row.kind === 'daily' &&
        row.time.replace(/\.000$/, '') === t.daily.time &&
        row.timeZone === t.daily.time_zone
      )
    case 'weekly':
      return (
        row.kind === 'weekly' &&
        row.time.replace(/\.000$/, '') === t.weekly.time &&
        row.timeZone === t.weekly.time_zone &&
        row.weekdays.join() === t.weekly.weekdays.join()
      )
    case 'cron':
      return row.kind === 'cron' && row.expression === t.cron.expression && row.timeZone === t.cron.time_zone
    case 'after':
      return row.kind === 'after' && row.afterSeconds === t.after_seconds
    case 'every':
      return row.kind === 'every' && row.everySeconds === t.every_seconds
    case 'at':
      return (
        row.kind === 'at' &&
        Date.parse(row.scheduledAt) ===
          Date.parse(typeof t.at === 'string' ? t.at : t.at.date + 'T' + t.at.time)
      )
    case 'rrule':
      return row.kind === 'rrule' && row.rrule === t.rrule
  }
}

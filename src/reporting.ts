import { z } from 'zod'

export const reportMode = z.enum(['active', 'card', 'board'])
export const taskReportMode = reportMode.or(z.enum(['errors', 'daily']))
type Mode = z.infer<typeof taskReportMode>

// A quoted task belongs to its recipient. Only the surrounding instruction can override reporting.
const quiet =
  /(?:不用|不要|不必|无需|不需要)(?:再|主动|单独)?(?:告诉我|通知我|跟我说|给我汇报|汇报|回复我|回我)(?=$|[，。！？；,;!\s])/gu
export function withoutQuietRequest(text: string) {
  return text.replace(quiet, '')
}
export function preference(text: string): Mode | undefined {
  const request = text.replace(/「[^」]*」|“[^”]*”|"[^"]*"/gu, '')
  if (
    withoutQuietRequest(request) !== request ||
    /(?:只|仅)(?:记在|放到|放在|进|看)?(?:任务)?看板/.test(request)
  )
    return 'board'
  if (
    /(?:出(?:了)?问题|异常|失败|有问题|出错)(?:时|了)?(?:才|再)(?:找我|通知|汇报|告诉我|跟我说)/.test(request)
  )
    return 'errors'
  if (/(?:每天|每日)(?:统一|一起)?(?:汇总|汇报|总结)一次|(?:放进|纳入|加入)每日简报/.test(request))
    return 'daily'
  if (/(?:只|仅|用)(?:发|看|显示)?卡片/.test(request)) return 'card'
  if (
    /(?:做完|完成|结束|出结果)(?:了|后|时)?[，,\s]*(?:直接|马上|记得|再)?(?:告诉我|通知我|回我|跟我说|给我汇报)|主动汇报/.test(
      request,
    )
  )
    return 'active'
}

export function reportTime(
  mode: Mode | undefined,
  urgent: boolean,
  delay: number,
  time: string,
  now = Date.now(),
) {
  if (mode === 'daily') {
    const at = new Date(now)
    const [hour, minute] = time.split(':').map(Number)
    at.setHours(hour, minute, 0, 0)
    if (at.getTime() <= now) at.setDate(at.getDate() + 1)
    return at.getTime()
  }
  return now + (urgent ? 0 : delay * 1000)
}

export function conclusion(text: string) {
  const lines = text
    .split('\n')
    .map((line) => line.replace(/^[#>*▸\s]+/u, '').trim())
    .filter(Boolean)
  const at = lines.findLastIndex((line) =>
    /^(?:最终)?(?:结论|结果|总结|交付物)\s*(?:\*{2})?[:：]|^(?:最终)?(?:结论|结果|总结)\**$/.test(line),
  )
  if (at >= 0) return /[:：].+/.test(lines[at]) ? lines[at] : (lines[at + 1] ?? lines[at])
  const step = /^\[?\d+\s*\/\s*\d+\]?\s*(?:已完成|完成|已|阶段|进度|[:：])/u
  if (step.test(lines[0])) return lines.findLast((line) => !step.test(line)) ?? lines.at(-1)!
  return text.split('\n')[0]
}

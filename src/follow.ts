import { followDefaults } from './follow-defaults.ts'
import { z } from 'zod'

export const followLimits = z.object({
  minutes: z.number().int().min(0).max(10080),
  automatic: z.number().int().min(0).max(1000),
  questions: z.number().int().min(0).max(20),
})
type Limits = z.infer<typeof followLimits>
export const followState = z.object({
  count: z.number().int().nonnegative(),
  automatic: followLimits.shape.automatic.optional(),
  deadline: z.number().optional(),
  previous: z.string().optional(),
  stopped: z.string().optional(),
})
type State = z.infer<typeof followState>

export const noFollow =
  /(?:不要|别|不用|无需|禁止|不必|不准|不得|不需要|暂不|先不|不)(?:再|自动|继续)?(?:问|催|跟进|补证|追问|测试|验证)|只(?:需)?回复|仅回复|只发一次/
export function startFollow(
  body: string,
  settings: { mode?: string; followUp?: Limits },
  budget?: Budget,
): State | undefined {
  const limits = settings.followUp ?? followDefaults
  if (
    !limits.questions ||
    !settings.mode ||
    settings.mode === 'confirm' ||
    !/(?:测试|验证|核验|依据|凭证|验收|证明|证据)/.test(body) ||
    noFollow.test(body)
  )
    return
  const minutes = budget?.minutes ?? limits.minutes
  return {
    count: 0,
    deadline: minutes ? Date.now() + minutes * 60000 : undefined,
    automatic: budget?.automatic,
  }
}
export function questionLimit(follow: State, limits = followDefaults) {
  return Math.min(limits.questions, limits.automatic || Infinity, follow.automatic ?? Infinity)
}
export function stopReason(follow: State, detail: string, limits = followDefaults) {
  if (follow.stopped) return follow.stopped
  if (follow.deadline && Date.now() >= follow.deadline) return '补证已到时限'
  if (follow.count >= questionLimit(follow, limits)) return '补证已到次数上限'
  if (follow.previous) {
    const normalize = (s: string) => s.replace(/[\s。，、！!?？.]+/gu, '')
    if (normalize(detail) === normalize(follow.previous) || !/(?:新增|补充|另有|另外|第\d+项)/.test(detail))
      return '补证没有新进展，已停止追问'
  }
}
export const evidenceQuestion =
  '只补充上一条交办已经取得的验证依据。请列出实际测试结果、可核对的产物或尚缺的证据。不要重新执行任务，不要调用工具或修改文件。缺少依据就说明原因。'

// Only an owner-authored prefix is a budget. A quoted objective or tool argument cannot set it.
export const taskBudget = followLimits.pick({ minutes: true, automatic: true }).partial().extend({
  rounds: z.number().int().positive().optional(),
})
type Budget = z.infer<typeof taskBudget>

export function readBudget(text: string) {
  const input = text.trimStart()
  if (!input.startsWith('【预算')) return { instruction: input }
  const prefix = /^【预算[：:]?\s*([^】]+)】/u.exec(input)
  const invalid = () => Error('预算格式有误。请在开头写【预算 15分钟 3轮】或【预算 15分钟 自动交办1次】。')
  if (!prefix || input.slice(prefix[0].length).trimStart().startsWith('【预算')) throw invalid()
  const match = /^(?:(\d+)分钟)?(?:[，,]?(?:(\d+)轮|自动交办(\d+)次))?$/u.exec(prefix[1].replace(/\s/g, ''))
  if (!match || !match[0]) throw invalid()
  const parsed = taskBudget.safeParse({
    ...(match[1] && { minutes: Number(match[1]) }),
    ...(match[2] && { rounds: Number(match[2]) }),
    ...(match[3] && { automatic: Number(match[3]) }),
  })
  if (!parsed.success || parsed.data.minutes === 0) throw invalid()
  return { budget: parsed.data, instruction: input.slice(prefix[0].length).trimStart() }
}

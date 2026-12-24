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
  deadline: z.number().optional(),
  previous: z.string().optional(),
  stopped: z.string().optional(),
})
type State = z.infer<typeof followState>

export const noFollow =
  /(?:不要|别|不用|无需|禁止|不必|不准|不得|不需要|暂不|先不|不)(?:再|自动|继续)?(?:问|催|跟进|补证|追问|测试|验证)|只(?:需)?回复|仅回复|只发一次/
export function startFollow(body: string, settings: { mode?: string; followUp?: Limits }): State | undefined {
  const limits = settings.followUp ?? followDefaults
  if (
    !limits.questions ||
    !settings.mode ||
    settings.mode === 'confirm' ||
    !/(?:测试|验证|核验|依据|凭证|验收|证明|证据)/.test(body) ||
    noFollow.test(body)
  )
    return
  return { count: 0, deadline: limits.minutes ? Date.now() + limits.minutes * 60000 : undefined }
}
export function stopReason(follow: State, detail: string, limits = followDefaults) {
  if (follow.stopped) return follow.stopped
  if (follow.deadline && Date.now() >= follow.deadline) return '补证已到时限'
  if (follow.count >= limits.questions || (limits.automatic && follow.count >= limits.automatic))
    return '补证已到次数上限'
  if (follow.previous) {
    const normalize = (s: string) => s.replace(/[\s。，、！!?？.]+/gu, '')
    if (normalize(detail) === normalize(follow.previous) || !/(?:新增|补充|另有|另外|第\d+项)/.test(detail))
      return '补证没有新进展，已停止追问'
  }
}
export const evidenceQuestion =
  '只补充上一条交办已经取得的验证依据。请列出实际测试结果、可核对的产物或尚缺的证据。不要重新执行任务，不要调用工具或修改文件。缺少依据就说明原因。'

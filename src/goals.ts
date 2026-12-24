import type { GoalView } from '@deepseek-ai/dsh-goal'
import { z } from 'zod'

export const goalRequest = z
  .object({
    sessionId: z.string().min(1),
    action: z.enum(['get', 'create', 'edit', 'pause', 'resume']),
    objective: z.string().trim().min(1).max(6000).optional(),
  })
  .strict()
export type GoalRequest = z.infer<typeof goalRequest>
export type GoalRead = { configRevision: number; goal: GoalView | null }
export const goalTracking = z.object({
  id: z.string().min(1),
  revision: z.number().int().positive(),
  deadline: z.number().optional(),
  budgetPaused: z.boolean().optional(),
  pauseReason: z.string().optional(),
})
export type GoalTracking = z.infer<typeof goalTracking>

// Only the action clause authorizes a mutation. The rest is either literal content
// or a separate reporting instruction, never permission to resume an old goal.
export function goalInstruction(text: string, action: GoalRequest['action']) {
  const command =
    action === 'create' || action === 'edit' ? text.trim().split(/[：:「“"]/u, 1)[0] : text.trim()
  return command.replace(/(?:不再|不要|无需|不用)(?:另|另外|重复)?(?:发送|发起|发)?(?:任何|新)?交办/gu, '')
}

export function exactObjective(text: string, objective: string) {
  const match =
    /(?:目标|\bgoal\b|持续推进)\s*(?:改为|改成|调整为|设置为|设为|为|是)?\s*[：:]?\s*(.+)$/isu.exec(
      text.trim(),
    )
  if (!match) return false
  const body = match[1].trim()
  const quoted = /^(?:「([\s\S]*)」|“([\s\S]*)”|"([\s\S]*)")[。！!]?$/u.exec(body)
  return quoted
    ? objective === (quoted[1] ?? quoted[2] ?? quoted[3])
    : body === objective || body === objective + '。'
}

export function explicitGoal(text: string, action: Exclude<GoalRequest['action'], 'get'>) {
  const verbs = {
    create: /创建|新建|设置|设定|开启|启动|设为|设个|建立|持续推进/,
    edit: /修改|更改|编辑|改为|改成|更新|调整/,
    pause: /暂停|停止|停下/,
    resume: /恢复|继续|重新启动|重启|重新激活/,
  }
  const instruction = goalInstruction(text, action)
  if (action === 'resume' || action === 'pause') {
    // “用户创建的目标” describes the target, unlike “创建目标” or “修改目标为继续…”.
    const command = instruction.replace(/(?:创建|新建|设定|设置|修改|更改|编辑|更新|调整)的/g, '')
    if (verbs.edit.test(command) || /创建|新建|设定|设置/.test(command)) return false
  }
  return (
    /目标|\bgoal\b|持续推进/i.test(instruction) &&
    verbs[action].test(instruction) &&
    !/(?:不要|别|不许|暂不|不必|不想|不应|不能|无需|取消|禁止|先不|只查|只读查看|讨论|考虑|假设|例如|怎么|如何|能否|可以吗|是否|起草|草稿|不再|查看|查询|了解|看看|有没有|之前|不启动|不设置|不恢复|不创建|不修改|不继续|不用|不执行|请勿|勿改|先看|只想|只问)/.test(
      instruction,
    )
  )
}

export function goalProgress(tracked: GoalTracking, goal: GoalView | null) {
  const stopped = (detail: string) => ({ status: 'review', ended: true as const, detail })
  if (!goal || goal.id !== tracked.id) return stopped('原目标已移除或替换，停止跟踪。')
  const rounds = '原生轮次 ' + goal.roundsStarted + '/' + goal.maxGoalRounds
  if (
    goal.revision !== tracked.revision &&
    !(goal.revision === tracked.revision + 1 && goal.phase !== 'active')
  )
    return stopped('原生目标已变更，停止旧版本的跟踪。')
  if (goal.phase === 'paused')
    return stopped(
      (tracked.pauseReason
        ? tracked.pauseReason + '助理已暂停目标。'
        : tracked.budgetPaused
          ? '已到时限，助理暂停了目标。'
          : '原生目标已暂停，需明确恢复。') + rounds,
    )
  if (goal.phase === 'blocked')
    return stopped(
      '原生目标受阻。' +
        (goal.blockedReason?.code === 'round-limit'
          ? '已到原生轮数上限。'
          : (goal.blockedReason?.message ?? '请检查目标会话。')) +
        ' ' +
        rounds,
    )
  if (goal.phase === 'complete')
    return { status: 'completed', detail: '执行方已将原生目标标为完成，尚未独立验收。' + rounds }
  if (tracked.budgetPaused && goal.activation !== 'armed')
    return stopped('已到时限，仅解除目标自动续行，保留当前输入。' + rounds)
  if (goal.activation !== 'armed') return stopped('原生目标未激活，需明确恢复。' + rounds)
  return { status: 'running', detail: '原生目标已激活，' + rounds }
}

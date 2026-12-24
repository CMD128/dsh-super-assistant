import { createHash } from 'node:crypto'
import { z } from 'zod'

export const cadence = z.object({
  mode: z.enum(['manual', 'changes', 'daily', 'weekly']),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  day: z.number().int().min(0).max(6),
})
export const briefingRecord = z.object({
  kind: z.literal('briefing'),
  digest: z.string(),
  text: z.string(),
  at: z.number(),
  sources: z.array(z.object({ taskId: z.string(), workspaceId: z.string(), sessionId: z.string() })),
  failed: z.boolean(),
})
type Cadence = z.infer<typeof cadence>
export type Briefing = z.infer<typeof briefingRecord>
export type Generate = (facts: string, purpose?: 'result' | 'patrol') => Promise<string>

export function due(schedule: Cadence, now: Date) {
  if (schedule.mode === 'manual') return false
  if (schedule.mode === 'changes') return true
  const time = [now.getHours(), now.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')
  return time === schedule.time && (schedule.mode === 'daily' || schedule.day === now.getDay())
}

export function fingerprint(facts: string) {
  return createHash('sha256').update(facts).digest('hex')
}

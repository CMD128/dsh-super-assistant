import { z } from 'zod'

const ids = z
  .string()
  .trim()
  .min(1)
  .transform((s) => [...new Set(s.split(/[,，]/).map((x) => x.trim()))])
  .pipe(z.array(z.string().min(1)).min(1))
export const sessionRequest = z
  .object({
    action: z.enum(['list', 'preview', 'archive', 'restore', 'remove']),
    workspaceId: z.string().trim().min(1),
    sessionIds: ids.optional(),
    itemIds: ids.optional(),
  })
  .strict()
export type SessionCheck = {
  revision: number
  workspaceId: string
  archived: boolean
  items: Map<string, string>
}
export type SessionChecks = Map<string, SessionCheck>

export type SessionPlan = {
  action: 'archive' | 'restore'
  revision: number
  workspaceId: string
  sessionIds: string[]
}

import { z } from 'zod'
import { fetchJson } from '@/api/client'

export const webhookSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['people']),
  paused: z.boolean(),
  created_at: z.string(),
})
export type Webhook = z.infer<typeof webhookSchema>

const madeSchema = z.object({ webhook: webhookSchema, secret: z.string() })
const secretSchema = z.object({ secret: z.string() })

export const deliverySchema = z.object({
  at: z.string(),
  code: z.number(),
  /** What changed, or `error` naming a place in the body. */
  summary: z.record(z.string(), z.union([z.number(), z.string()])),
})
export type Delivery = z.infer<typeof deliverySchema>

export const listWebhooks = () => fetchJson('/api/webhooks', z.array(webhookSchema))

export const makeWebhook = (name: string) =>
  fetchJson('/api/webhooks', madeSchema, {
    method: 'POST',
    body: JSON.stringify({ name, kind: 'people' }),
  })

export const changeWebhook = (id: string, change: { name?: string; paused?: boolean }) =>
  fetchJson(`/api/webhooks/${encodeURIComponent(id)}`, webhookSchema, {
    method: 'PATCH',
    body: JSON.stringify(change),
  })

export const replaceSecret = (id: string) =>
  fetchJson(`/api/webhooks/${encodeURIComponent(id)}/secret`, secretSchema, { method: 'POST' })

export const removeWebhook = (id: string) =>
  fetchJson(`/api/webhooks/${encodeURIComponent(id)}`, z.unknown(), { method: 'DELETE' })

export const listDeliveries = (id: string) =>
  fetchJson(`/api/webhooks/${encodeURIComponent(id)}/deliveries`, z.array(deliverySchema))

/** Where a sender posts; the browser's own origin is the instance's. */
export const hookUrl = (id: string) => `${window.location.origin}/api/hooks/${id}`

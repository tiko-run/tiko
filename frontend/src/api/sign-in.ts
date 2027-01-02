import { z } from 'zod'
import { fetchJson } from '@/api/client'

const stepSchema = z.object({
  flow: z.string(),
  // `name`: the address is theirs and somebody new only has to say who they are.
  step: z.enum(['code', 'name']),
  email: z.string(),
  // Named when the code also adds this service to the account.
  service: z.string().nullish(),
})
/** What a sign-in waits for; it goes on in this browser only. */
export type Step = z.infer<typeof stepSchema>

const post = (body: object) => ({ method: 'POST', body: JSON.stringify(body) })

/** Answers the same whether or not the address has an account. */
export function mailCode(email: string, invite?: string) {
  return fetchJson('/api/auth/mail', stepSchema, post({ email, invite }))
}

export function mailAgain(flow: string) {
  return fetchJson('/api/auth/mail/again', z.null(), post({ flow }))
}

/** Signs in, confirms or changes the address: whatever the code was asked for. Somebody new has
 * one more step, which comes back. */
export function enterCode(flow: string, code: string) {
  return fetchJson('/api/auth/mail/code', stepSchema.nullable(), post({ flow, code }))
}

export function giveName(flow: string, name: string) {
  return fetchJson(`/api/auth/flow/${encodeURIComponent(flow)}/name`, z.null(), post({ name }))
}

/** The wait for a code, when the page was loaded anew on the way back from a service. */
export function readFlow(flow: string) {
  return fetchJson(`/api/auth/flow/${encodeURIComponent(flow)}`, stepSchema)
}

const leaveSchema = z.object({ url: z.string() })

/** The service's page to go to; it sends the person back signed in. */
export function startService(name: string, invite?: string) {
  return fetchJson(`/api/auth/services/${name}/start`, leaveSchema, post({ invite }))
}

/** The same, to sign in with this service from now on. */
export function addService(name: string) {
  return fetchJson(`/api/me/sign-in/services/${name}`, leaveSchema, post({}))
}

export function removeService(name: string) {
  return fetchJson(`/api/me/sign-in/services/${name}`, z.null(), { method: 'DELETE' })
}

const mineSchema = z.object({
  email: z.string().nullable(),
  has_password: z.boolean(),
  services: z.array(
    z.object({ name: z.string(), email: z.string().nullable(), added_at: z.string() }),
  ),
})
export type MySignIn = z.infer<typeof mineSchema>

export function getMySignIn() {
  return fetchJson('/api/me/sign-in', mineSchema)
}

/** `confirm_sign_in` when the person has not proved lately that it is them. */
export function changeEmail(email: string) {
  return fetchJson('/api/me/sign-in/email', stepSchema, {
    method: 'PUT',
    body: JSON.stringify({ email }),
  })
}

export function confirmByPassword(password: string) {
  return fetchJson('/api/me/sign-in/confirm', z.null(), post({ password }))
}

export function confirmByMail() {
  return fetchJson('/api/me/sign-in/confirm', stepSchema, post({}))
}

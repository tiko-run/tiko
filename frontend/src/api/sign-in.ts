import { z } from 'zod'
import { fetchJson } from '@/api/client'

const stepSchema = z.object({ flow: z.string(), step: z.literal('code'), email: z.string() })
/** A wait for the code sent to `email`; it works in this browser only. */
export type CodeStep = z.infer<typeof stepSchema>

const post = (body: object) => ({ method: 'POST', body: JSON.stringify(body) })

/** Answers the same whether or not the address has an account. */
export function mailCode(email: string) {
  return fetchJson('/api/auth/mail', stepSchema, post({ email }))
}

export function mailAgain(flow: string) {
  return fetchJson('/api/auth/mail/again', z.null(), post({ flow }))
}

/** Signs in, confirms or changes the address: whatever the code was asked for. */
export function enterCode(flow: string, code: string) {
  return fetchJson('/api/auth/mail/code', z.null(), post({ flow, code }))
}

const mineSchema = z.object({ email: z.string().nullable(), has_password: z.boolean() })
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

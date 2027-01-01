import { z } from 'zod'
import { fetchJson } from '@/api/client'
import { seenHere } from '@/lib/workspace'

export const placeSchema = z.object({
  id: z.string(),
  name: z.string(),
  role: z.enum(['admin', 'member']),
  // Answers for the workspace; nobody does in a demo one.
  owner: z.boolean().optional(),
})
/** A workspace the person is in, and their role there. */
export type Place = z.infer<typeof placeSchema>

export const meSchema = z.object({
  id: z.string(),
  username: z.string(),
  name: z.string(),
  // The role in the workspace this tab has open; null for someone in no workspace.
  role: z.enum(['admin', 'member']).nullable(),
  // Runs the server: updates, privacy and accounts.
  server_admin: z.boolean(),
  workspace: z.object({ id: z.string(), name: z.string() }).nullable(),
  // Every workspace of the person, by name; read them with `placesOf`.
  workspaces: z.array(placeSchema).optional(),
  // Sent only by a server that lets people create workspaces.
  can_create_workspace: z.boolean().optional(),
  // Set for a demo visitor: when their boards are deleted unless they come back.
  demo_expires_at: z.string().nullish(),
  // The first admin, until they replace the password from the log or a file.
  must_change_password: z.boolean().optional(),
})
export type Me = z.infer<typeof meSchema>

const statusSchema = z.object({
  signed_in: z.boolean(),
  me: meSchema.nullable(),
  // The instance is a public demo: anyone starts without an account.
  demo: z.boolean().optional(),
})

export function getAuthStatus() {
  return fetchJson('/api/auth/status', statusSchema).then((status) => ({
    ...status,
    me: status.me && seenHere(status.me),
  }))
}

export function signIn(credentials: { username: string; password: string }) {
  return fetchJson('/api/auth/login', z.null(), {
    method: 'POST',
    body: JSON.stringify(credentials),
  })
}

export function startDemo() {
  return fetchJson('/api/auth/demo', z.null(), { method: 'POST' })
}

export function signUp(account: { name: string; username: string; password: string }) {
  return fetchJson('/api/auth/signup', meSchema, {
    method: 'POST',
    body: JSON.stringify(account),
  }).then(seenHere)
}

export function signOut() {
  return fetchJson('/api/auth/logout', z.null(), { method: 'POST' })
}

export function signOutEverywhere() {
  return fetchJson('/api/auth/logout-all', z.null(), { method: 'POST' })
}

export function updateMe(change: { name?: string; username?: string }) {
  return fetchJson('/api/me', meSchema, { method: 'PATCH', body: JSON.stringify(change) }).then(
    seenHere,
  )
}

export function changePassword(change: { current: string; new: string }) {
  return fetchJson('/api/me/password', z.null(), {
    method: 'PUT',
    body: JSON.stringify(change),
  })
}

/** A new workspace the person owns; `workspace_limit` when they cannot have one more. */
export function createWorkspace(name: string) {
  return fetchJson('/api/workspaces', placeSchema, {
    method: 'POST',
    body: JSON.stringify({ name }),
  })
}

/** An admin names the open workspace. */
export function renameWorkspace(name: string) {
  return fetchJson('/api/workspace', placeSchema, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  })
}

/** The owner makes another member the owner; they stay an admin. */
export function handOver(userId: string) {
  return fetchJson('/api/workspace/owner', z.null(), {
    method: 'PUT',
    body: JSON.stringify({ user_id: userId }),
  })
}

const leavingSchema = z.object({
  // Boards that would pass to the owner, the trash included.
  boards: z.number(),
  // Null in a demo workspace, which nobody leaves.
  owner_id: z.string().nullable(),
  owner_name: z.string().nullable(),
  // Nobody else is there to hand the workspace to.
  alone: z.boolean(),
})

export function readLeaving() {
  return fetchJson('/api/me/workspace', leavingSchema)
}

export function leaveWorkspace() {
  return fetchJson('/api/me/workspace', z.null(), { method: 'DELETE' })
}

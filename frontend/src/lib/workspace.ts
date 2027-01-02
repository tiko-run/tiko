import type { Me, Place } from '@/api/auth'
import { loadPage } from '@/lib/page-load'

/**
 * The workspace this tab works in. It is found once and holds until the page is loaded anew, so
 * nothing read in one workspace is left when the next one opens. Requests name it, also for a
 * person in one: a tab forgotten on Acme must never write into Birch.
 */
type Open = { id: string; person: string; several: boolean }

let open: Open | null = null
const listeners = new Set<() => void>()

export const openWorkspace = () => open?.id ?? null
export const openedFor = () => open?.person ?? null

export function onWorkspace(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setWorkspace(next: Open | null) {
  if (open?.id === next?.id && open?.person === next?.person && open?.several === next?.several)
    return
  open = next
  if (next) {
    remember(next.id)
    adoptInputs(next.id)
  }
  for (const listener of listeners) listener()
}

const LAST = 'tiko.workspace'

/** The workspace used last in this browser: where `/` leads someone in several. */
export function lastWorkspace(): string | null {
  try {
    return localStorage.getItem(LAST)
  } catch {
    return null
  }
}

function remember(id: string) {
  try {
    localStorage.setItem(LAST, id)
  } catch {
    // Storage blocked: `/` opens the first one by name.
  }
}

const INPUTS = 'tiko.card.recent'

/** What this browser keeps for a workspace; before one is open, the name from older versions. */
export const inWorkspace = (key: string) => (open ? `${key}:${open.id}` : key)

/** Inputs kept by a version that knew no workspaces belong to the first one that opens. */
function adoptInputs(id: string) {
  try {
    const old = Object.keys(localStorage).filter(
      (key) => key === INPUTS || key.startsWith(`${INPUTS}.`),
    )
    for (const key of old) {
      const now = `${INPUTS}:${id}${key.slice(INPUTS.length)}`
      if (localStorage.getItem(now) === null)
        localStorage.setItem(now, localStorage.getItem(key) ?? '[]')
      localStorage.removeItem(key)
    }
  } catch {
    // Storage blocked: there was nothing to keep.
  }
}

const NAMED = /^\/w\/([^/]+)\/?$/

/** The workspace named in the address, or null. */
export const workspaceInAddress = (pathname = window.location.pathname) =>
  NAMED.exec(pathname)?.[1] ?? null

export const workspaceHref = (id: string) => `/w/${encodeURIComponent(id)}`

/** Home of the open workspace; someone in one workspace keeps the address they always had. */
export const homePath = () => (open?.several ? workspaceHref(open.id) : '/')

/** Whether the page is the app itself, not a public link's page. */
export const inApp = () => window.location.pathname === '/' || workspaceInAddress() !== null

export function switchWorkspace(id: string) {
  loadPage(workspaceHref(id))
}

/** The person's workspaces; a server from before they were listed names the only one. */
export function placesOf(me: Me): Place[] {
  if (me.workspaces) return me.workspaces
  return me.workspace && me.role ? [{ ...me.workspace, role: me.role }] : []
}

/** The person as the open workspace has them: their role and its name, null outside it. */
export function seenHere(me: Me): Me {
  if (!open || open.person !== me.id) return me
  const here = placesOf(me).find((place) => place.id === open?.id)
  return {
    ...me,
    role: here?.role ?? null,
    workspace: here ? { id: here.id, name: here.name } : null,
  }
}

// Which routes work in a workspace; the same list as in backend/app/api/workspace.py, checked on
// both sides by workspace.fixtures.json.
const SERVER = new Set([
  'auth',
  'accounts',
  'privacy',
  'version',
  'update',
  'public',
  'v1',
  'mcp',
  'hooks',
  'workspaces',
])

function namesItself(method: string, path: string) {
  const [root, ...rest] = path
    .replace(/^\/api\//, '')
    .split(/[?#]/, 1)[0]
    .split('/')
  const below = rest.join('/')
  if (root === 'boards') return below !== '' && below !== 'import'
  if (root === 'invites') return below !== '' && method !== 'DELETE'
  if (root === 'me') return ['', 'password', 'sign-in'].includes(rest[0] ?? '')
  return SERVER.has(root)
}

/** The address of a request, with the open workspace where the route works in one. */
export function apiPath(path: string, method = 'GET'): string {
  if (!open || namesItself(method, path)) return path
  return `/api/w/${encodeURIComponent(open.id)}${path.slice('/api'.length)}`
}

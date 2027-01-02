// Runs before anything reads the address, so it is the first import of main.tsx.

const KEY = 'tiko.leftFrom'
// What the server says on the way back from a service.
export const SAID = ['flow', 'sign_in_error', 'service', 'added', 'settings']
export type Said = Record<string, string>

/** Goes to a service's page; the way back leads here again, to a board or an invite. */
export function leaveFor(url: string) {
  try {
    sessionStorage.setItem(KEY, window.location.pathname + window.location.search)
  } catch {
    // Storage blocked: the way back leads to Home.
  }
  window.location.assign(url)
}

/** The service sends everyone to the plain address: puts back the one they left from. */
export function comeBack() {
  let left: string | null = null
  try {
    left = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
  } catch {
    return
  }
  const here = new URL(window.location.href)
  // Another address was opened meanwhile: that one wins.
  if (!left?.startsWith('/') || here.pathname !== '/') return
  const said = [...here.searchParams].filter(([name]) => SAID.includes(name))
  if (said.length < here.searchParams.size) return
  const to = new URL(left, window.location.origin)
  if (to.origin !== here.origin) return
  // The open section of Settings stays, unless the server names one.
  for (const name of SAID) if (name !== 'settings') to.searchParams.delete(name)
  for (const [name, value] of said) to.searchParams.set(name, value)
  window.history.replaceState(null, '', to)
}

/** Reads what the server said and takes it out of the address, so a reload does not repeat it. */
export function takeSaid(...names: string[]) {
  const url = new URL(window.location.href)
  const found = names.map((name) => url.searchParams.get(name))
  if (found.some((value) => value !== null)) {
    for (const name of names) url.searchParams.delete(name)
    window.history.replaceState(window.history.state, '', url)
  }
  return found
}

/** Signing in goes on here: a code is waited for, or a service did not let the person in. */
export function signInGoesOn() {
  if (typeof window === 'undefined') return false
  const query = new URLSearchParams(window.location.search)
  return query.has('flow') || query.has('sign_in_error')
}

if (typeof window !== 'undefined') comeBack()

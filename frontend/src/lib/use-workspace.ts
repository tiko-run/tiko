import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useSyncExternalStore } from 'react'
import type { Me } from '@/api/auth'
import { boardWorkspace } from '@/api/boards'
import { ApiError } from '@/api/client'
import { boardInAddress } from '@/lib/navigation'
import { loadPage } from '@/lib/page-load'
import {
  homePath,
  inApp,
  lastWorkspace,
  onWorkspace,
  openedFor,
  openWorkspace,
  placesOf,
  seenHere,
  setWorkspace,
  workspaceInAddress,
} from '@/lib/workspace'

/**
 * `asking`: not known yet. `none`: the person is in no workspace. `unknown`: the address names one
 * they are not in. `lost`: they are not in the one this tab has open any more.
 */
export type Where = 'asking' | 'open' | 'none' | 'unknown' | 'lost'

const LOOKUP = 'board-workspace'

const notFound = (error: unknown) => error instanceof ApiError && error.code === 'not_found'

/** The workspace of the board in the address, for someone who may have it in another one.
 * `failed`: nobody knows yet, which is not the same as no access. */
export function useBoardWorkspace(
  person: string | undefined,
  board: string | null,
  enabled: boolean,
) {
  const query = useQuery({
    queryKey: [LOOKUP, person, board],
    queryFn: () => boardWorkspace(board ?? ''),
    enabled: enabled && board !== null,
    staleTime: Infinity,
    // No such board, or not theirs: asking again says the same.
    retry: (count, error) => !notFound(error) && count < 1,
  })
  return { ...query, failed: query.error && !notFound(query.error) ? query.error : null }
}

/** Whether the address is another workspace's Home. A board in it would win over the name. */
function elsewhere() {
  const named = workspaceInAddress()
  return named !== null && named !== openWorkspace() && !boardInAddress()
}

type Options = {
  board: string | null
  /** The workspace a public link was found to be in. */
  linked?: string
  /** Nothing to open yet: an invite's page, or a public link still being looked up. */
  waiting: boolean
}

/** Opens the workspace of this tab: the board's own, then the one in the address, then the last
 * one used, then the first by name. */
export function useWorkspace(
  me: Me | null | undefined,
  { board, linked, waiting }: Options,
): Where {
  const queryClient = useQueryClient()
  const id = useSyncExternalStore(onWorkspace, openWorkspace, () => null)
  const person = useSyncExternalStore(onWorkspace, openedFor, () => null)
  const places = me ? placesOf(me) : []
  const several = places.length > 1
  const opened = !!me && id !== null && person === me.id
  const named = typeof window === 'undefined' ? null : workspaceInAddress()
  const asked = useBoardWorkspace(me?.id, board, !!me && !opened && !waiting && several && !linked)

  let where: Where = 'asking'
  let next: string | undefined
  const has = (wanted: string | null | undefined) => places.some((place) => place.id === wanted)
  if (!me || waiting) where = 'asking'
  else if (places.length === 0) where = 'none'
  else if (opened) where = has(id) ? 'open' : 'lost'
  else if (linked && has(linked)) next = linked
  else if (named && !board && !has(named)) where = 'unknown'
  else if (!several) next = places[0].id
  else if (board && (asked.isPending || asked.failed)) where = 'asking'
  else if (board && has(asked.data)) next = asked.data
  else if (named && has(named)) next = named
  else next = has(lastWorkspace()) ? (lastWorkspace() ?? undefined) : places[0].id

  const meId = me?.id
  useEffect(() => {
    if (!meId) return
    // Another account signed in on this tab: nothing the last one read is left for them, also
    // while their own workspace is still being looked up.
    if (openedFor() !== null && openedFor() !== meId) {
      // A lookup names its person, and theirs is already on its way.
      const kept: unknown[] = ['auth', LOOKUP]
      queryClient.removeQueries({ predicate: (query) => !kept.includes(query.queryKey[0]) })
      setWorkspace(null)
    }
    if (next) setWorkspace({ id: next, person: meId, several })
    else if (opened && id) setWorkspace({ id, person: meId, several })
    else return
    queryClient.setQueryData(['auth'], (was: { me: Me | null } | undefined) =>
      was?.me ? { ...was, me: seenHere(was.me) } : was,
    )
  }, [meId, next, opened, id, several, queryClient])

  useEffect(() => {
    // Back to another workspace is for `moved` below: its address must not be written over.
    if (!opened || !inApp() || elsewhere()) return
    // A board's address carries no workspace: the board knows its own.
    const path = board ? '/' : homePath()
    const url = new URL(window.location.href)
    if (url.pathname === path) return
    url.pathname = path
    window.history.replaceState(window.history.state, '', url)
  }, [opened, several, board])

  useEffect(() => {
    if (!opened) return
    // Back and Forward into another workspace load the page: this one's lists must not show there.
    const moved = () => {
      if (elsewhere()) loadPage()
    }
    window.addEventListener('popstate', moved)
    return () => window.removeEventListener('popstate', moved)
  }, [opened])

  return where
}

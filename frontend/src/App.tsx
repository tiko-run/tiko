import { useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { getAuthStatus } from '@/api/auth'
import { listBoards } from '@/api/boards'
import { AUTH_REQUIRED_EVENT, PASSWORD_CHANGE_EVENT, WORKSPACE_GONE_EVENT } from '@/api/client'
import { boardByPublicLink, readPublicToken } from '@/api/public'
import { AcceptInvite, readInviteLink } from '@/auth/AcceptInvite'
import { DoorBoard } from '@/auth/DoorBoard'
import { NoWorkspace } from '@/auth/NoWorkspace'
import { NewPassword } from '@/auth/NewPassword'
import { OtherWorkspace } from '@/auth/OtherWorkspace'
import { SignIn } from '@/auth/SignIn'
import { SignInNotes } from '@/auth/SignInNotes'
import { SettingsDialog } from '@/settings/SettingsDialog'
import { PrefixDialog } from '@/canvas/PrefixDialog'
import { Opening } from '@/board/Opening'
import { HelpButton } from '@/board/HelpButton'
import { UpdateBanner } from '@/board/UpdateBanner'
import { ElsewhereNotes } from '@/timers/ElsewhereNotes'
import { MyDay } from '@/day/MyDay'
import { ReminderWatch } from '@/timers/ReminderWatch'
import { UpdatedNotice } from '@/board/UpdateProgress'
import { FocusCapsule } from '@/focus/FocusCapsule'
import { useBoardLayer, useBoardMove } from '@/lib/board-transition'
import { cn } from '@/lib/utils'
import { useFocusVisible } from '@/focus/store'
import { NoAccess } from '@/board/NoAccess'
import { TopBar } from '@/board/TopBar'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Home } from '@/home/Home'
import {
  goTo,
  leavePublicLink,
  takeFirstBoard,
  useAddressBoard,
  useRenameOnOpen,
} from '@/lib/navigation'
import { signInGoesOn } from '@/lib/came-back'
import { ERROR_MS } from '@/lib/toast'
import { startErrorReports } from '@/lib/errorReports'
import { loadPage } from '@/lib/page-load'
import { useBoardTitle } from '@/lib/page-title'
import { useBoardWorkspace, useWorkspace } from '@/lib/use-workspace'
import { openWorkspace, placesOf } from '@/lib/workspace'

const RELOADED = 'tiko.reloadedForChunk'

// A tab opened before an upgrade asks for a chunk the server no longer has; reload once to get the new build.
function reloadOnce(error: unknown): Promise<never> {
  try {
    if (!sessionStorage.getItem(RELOADED)) {
      sessionStorage.setItem(RELOADED, '1')
      window.location.reload()
      return new Promise(() => {})
    }
  } catch {
    // Storage blocked: fall through and show the error instead of looping.
  }
  throw error
}

// xyflow needs the DOM, so the canvas is loaded only in the browser, never in prerender.
const loadCanvas = () => import('@/canvas/Canvas')
const Canvas = lazy(() =>
  loadCanvas().then((module) => {
    try {
      sessionStorage.removeItem(RELOADED)
    } catch {
      // Storage blocked: nothing to clear.
    }
    return module
  }, reloadOnce),
)

// Loaded with the canvas, for the same reason.
const PublicBoard = lazy(() => import('@/public/PublicBoard'))

// Server snapshot is false, client snapshot is true: tells prerender and hydration apart.
const subscribeNever = () => () => {}

export default function App() {
  const mounted = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  )
  const boardId = useAddressBoard()
  const renameOnOpen = useRenameOnOpen()
  const focusVisible = useFocusVisible()
  const [inviteLink] = useState(readInviteLink)
  // A public link is a page of its own, unless the person can open the board anyway.
  const [linkToken] = useState(() => (typeof window === 'undefined' ? null : readPublicToken()))
  const [signingIn, setSigningIn] = useState(signInGoesOn)
  const queryClient = useQueryClient()
  const auth = useQuery({ queryKey: ['auth'], queryFn: getAuthStatus, enabled: mounted })
  // The first admin sees only the new password screen until they set one.
  const held = auth.data?.me?.must_change_password === true
  const signedIn = auth.data?.signed_in === true && !held
  const serverAdmin = auth.data?.me?.server_admin ?? false
  const places = auth.data?.me ? placesOf(auth.data.me) : []
  // Removed from the workspace: the account still signs in, but has no boards to open.
  const outside = signedIn && !!auth.data?.me && places.length === 0
  const behindLink = useQuery({
    queryKey: ['by-public', linkToken],
    queryFn: () => boardByPublicLink(linkToken ?? ''),
    enabled: mounted && !!linkToken && signedIn && !outside,
    retry: false,
  })
  const linkedBoard = behindLink.data?.id
  const where = useWorkspace(signedIn ? auth.data?.me : null, {
    board: boardId,
    linked: behindLink.data?.workspace_id,
    waiting: !!inviteLink || (!!linkToken && !outside && behindLink.isPending),
  })
  // An answer without a person, as from an old server, has no workspace to wait for.
  const working = signedIn && (where === 'open' || !auth.data?.me)
  // Once the board behind the link is known, the page is that board's.
  const publicToken = linkedBoard ? null : linkToken
  useEffect(() => {
    if (linkedBoard) leavePublicLink(linkedBoard)
  }, [linkedBoard])
  const boards = useQuery({
    queryKey: ['boards'],
    queryFn: listBoards,
    enabled: mounted && working && !publicToken,
    // Home shows other people's changes too: its previews follow a board within a minute.
    refetchInterval: boardId ? false : 30_000,
  })

  useEffect(() => {
    if (signedIn) void startErrorReports().catch(() => undefined)
  }, [signedIn])

  // Until this person's workspace is open, the list may still be the last account's.
  const listed = working ? boards.data : undefined
  const mine = listed?.boards
  const others = listed?.all
  const current = boardId
    ? [...(mine ?? []), ...(others ?? [])].find((b) => b.id === boardId)
    : undefined
  useBoardTitle(signedIn ? current?.name : undefined)
  // A board stays in the list while it is open; one that leaves it is gone for this person.
  const opened = useRef(new Set<string>())
  const meId = auth.data?.me?.id
  useEffect(() => {
    // Another account signed in on this tab: boards the last one opened are not this one's.
    opened.current.clear()
  }, [meId])
  useEffect(() => {
    if (current) opened.current.add(current.id)
  }, [current])
  const layer = useRef<HTMLDivElement>(null)
  const moving = useBoardMove().phase !== 'still'
  useBoardLayer(layer, current?.id)
  // Home gets the canvas ready, so a board opens at once.
  const atHome = !boardId && !!mine
  useEffect(() => {
    if (atHome) void loadCanvas().catch(() => {})
  }, [atHome])
  const absent = !!boardId && !!listed && !current && !boards.isFetching
  // A link may lead into another workspace, also one they joined in another tab since this page
  // was loaded: the page is loaded there.
  const elsewhere = useBoardWorkspace(meId, boardId, absent && places.length > 0)
  const away = !!elsewhere.data && elsewhere.data !== openWorkspace()
  const missing =
    absent && !(places.length > 0 && (elsewhere.isPending || elsewhere.failed || away))
  useEffect(() => {
    if (absent && away) loadPage()
  }, [absent, away])

  useEffect(() => {
    // A board never opened here shows the no-access screen and keeps its address instead.
    if (!missing || !boardId || !opened.current.has(boardId)) return
    // The canvas says the same with this id when it finds out first.
    toast('You no longer have access to this board.', { id: 'board-lost', duration: ERROR_MS })
    goTo(null, { replace: true })
  }, [missing, boardId])

  useEffect(() => {
    if (mine?.length && takeFirstBoard()) goTo(mine[0].id)
  }, [mine])

  useEffect(() => {
    // Keeps what the answer says about the instance, like the demo switch.
    const signedOut = () =>
      queryClient.setQueryData(['auth'], (was: object | undefined) => ({
        ...was,
        signed_in: false,
        me: null,
      }))
    const recheck = () => void queryClient.invalidateQueries({ queryKey: ['auth'] })
    window.addEventListener(AUTH_REQUIRED_EVENT, signedOut)
    window.addEventListener(PASSWORD_CHANGE_EVENT, recheck)
    window.addEventListener(WORKSPACE_GONE_EVENT, recheck)
    return () => {
      window.removeEventListener(AUTH_REQUIRED_EVENT, signedOut)
      window.removeEventListener(PASSWORD_CHANGE_EVENT, recheck)
      window.removeEventListener(WORKSPACE_GONE_EVENT, recheck)
    }
  }, [queryClient])

  // The key keeps it one board from page to page, and lets it leave over Home.
  const door = (shown: boolean, waits = false) => (
    <DoorBoard key="door" shown={shown} waits={waits} />
  )

  if (mounted && publicToken) {
    const checking = auth.isPending || behindLink.isFetching
    return (
      <main className="bg-background relative h-dvh w-full overflow-hidden">
        <h1 className="sr-only">tiko</h1>
        {door(signingIn && !signedIn)}
        {signingIn && !signedIn ? (
          <>
            <SignIn
              demo={auth.data?.demo}
              ways={auth.data?.ways}
              // The sign-in form stays until the new session is known, so the guest view does not flash.
              onSignedIn={() =>
                void queryClient
                  .invalidateQueries({ queryKey: ['auth'] })
                  .finally(() => setSigningIn(false))
              }
            />
            <Button
              variant="ghost"
              size="sm"
              className="absolute top-4 left-4"
              onClick={() => setSigningIn(false)}
            >
              Back to the board
            </Button>
          </>
        ) : checking ? (
          <Skeleton className="absolute inset-0 rounded-none" />
        ) : (
          <Suspense fallback={<Skeleton className="absolute inset-0 rounded-none" />}>
            <PublicBoard
              token={publicToken}
              onSignIn={signedIn ? undefined : () => setSigningIn(true)}
            />
          </Suspense>
        )}
        {/* Somebody else's board, but the reminders are still their own. */}
        {working && meId && (
          <>
            <ReminderWatch person={meId} />
            <ElsewhereNotes />
          </>
        )}
      </main>
    )
  }

  if (mounted && inviteLink) {
    return (
      <main className="bg-background relative h-dvh w-full overflow-hidden">
        <h1 className="sr-only">tiko</h1>
        {door(true)}
        <AcceptInvite link={inviteLink} auth={auth} />
      </main>
    )
  }

  if (auth.data?.signed_in === false) {
    return (
      <main className="bg-background relative h-dvh w-full overflow-hidden">
        <h1 className="sr-only">tiko</h1>
        {door(true)}
        <SignIn
          demo={auth.data.demo}
          ways={auth.data.ways}
          onSignedIn={() => void queryClient.invalidateQueries()}
        />
      </main>
    )
  }

  if (held && auth.data?.me) {
    return (
      <main className="bg-background relative h-dvh w-full overflow-hidden">
        <h1 className="sr-only">tiko</h1>
        {door(true)}
        <NewPassword
          username={auth.data.me.username}
          onDone={() => void queryClient.invalidateQueries()}
        />
      </main>
    )
  }

  if (outside) {
    return (
      <main className="bg-background relative h-dvh w-full overflow-hidden">
        <h1 className="sr-only">tiko</h1>
        {door(true)}
        <NoWorkspace
          canCreate={!!auth.data?.me?.can_create_workspace}
          closed={auth.data?.me?.closed_workspaces}
        />
        {serverAdmin && <UpdateBanner />}
        <SettingsDialog />
        <SignInNotes />
      </main>
    )
  }

  if (signedIn && (where === 'unknown' || where === 'lost')) {
    return (
      <main className="bg-background relative h-dvh w-full overflow-hidden">
        <h1 className="sr-only">tiko</h1>
        {door(true)}
        <OtherWorkspace lost={where === 'lost'} places={places} />
      </main>
    )
  }

  const error = auth.error ?? boards.error
  const loading =
    !mounted || auth.isPending || (signedIn && boards.isPending) || (absent && !missing)
  const help = (home: boolean) => (
    <div
      className={cn(
        'absolute bottom-4 left-4 z-10',
        home ? 'md:bottom-0 md:left-0' : 'max-sm:bottom-20',
      )}
    >
      <HelpButton flat={home} admin={serverAdmin} demo={!!auth.data?.me?.demo_expires_at} />
    </div>
  )

  return (
    <main className="bg-background relative h-dvh w-full overflow-hidden">
      <h1 className="sr-only">tiko</h1>
      {/* An error is for the person to read, so nothing waits over it. */}
      {door(false, loading && !error && !elsewhere.failed)}
      {loading && <Skeleton className="absolute inset-0 rounded-none" />}
      {error && (
        <Alert variant="destructive" className="absolute top-20 left-1/2 w-96 -translate-x-1/2">
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
      )}
      {!error && elsewhere.failed && (
        <Alert variant="destructive" className="absolute top-20 left-1/2 w-96 -translate-x-1/2">
          <AlertDescription>
            {elsewhere.failed.message}{' '}
            <Button variant="link" size="inline" onClick={() => void elsewhere.refetch()}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {/* Home lies under a board only while one opens out of it or folds back into it. */}
      {mine && others && (!boardId || (current && moving)) && (
        <>
          <Home boards={mine} others={others} />
          <TopBar boards={mine} others={others} />
          {help(true)}
        </>
      )}
      {current && mine && others && (
        <div ref={layer} className="bg-background absolute inset-0 z-10 overflow-hidden">
          <Suspense fallback={<Opening board={current.id} />}>
            <Canvas key={current.id} boardId={current.id} />
          </Suspense>
          <TopBar boards={mine} others={others} current={current} renameOnOpen={renameOnOpen} />
          {help(false)}
        </div>
      )}
      {missing && <NoAccess />}
      {working && missing && help(false)}
      {signedIn && focusVisible && <FocusCapsule />}
      {signedIn && <UpdatedNotice />}
      {signedIn && <SignInNotes />}
      {serverAdmin && <UpdateBanner />}
      {working && <SettingsDialog />}
      {working && <PrefixDialog />}
      {working && meId && <ReminderWatch person={meId} />}
      {working && meId && <MyDay key={meId} person={meId} />}
    </main>
  )
}

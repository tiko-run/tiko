import {
  ChevronDown,
  Globe,
  House,
  Keyboard,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Search,
  Share2,
  Settings,
  SquareChevronRight,
  AlarmClock,
  CalendarCheck,
  Check,
  Building2,
  Sun,
  SunMoon,
  Timer,
  UserPlus,
} from 'lucide-react'
import { getVotes, votesKey } from '@/api/votes'
import { OPEN_VOTES_EVENT } from '@/voting/useVoting'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { getAuthStatus, signOut } from '@/api/auth'
import { canEdit, copiesKey, listCopies, type BoardSummary } from '@/api/boards'
import { RenameBoardForm, TrashBoardDialog } from '@/board/BoardActions'
import { BoardMenuItems } from '@/board/BoardMenuItems'
import { DemoMark } from '@/board/DemoMark'
import { SignUpDialog } from '@/auth/SignUp'
import { SavedCopiesDialog } from '@/board/SavedCopies'
import { ShareDialog } from '@/board/ShareDialog'
import { Faces } from '@/live/Avatar'
import { useBoardPeople } from '@/live/presence'
import { ShortcutsDialog } from '@/board/ShortcutsDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { setFocusVisible, useFocusVisible } from '@/focus/store'
import { setMyDay } from '@/day/open'
import { useCommands } from '@/search/commands'
import { COMMANDS_PREFIX, setSearchOpen } from '@/search/palette'
import { setTimerPanelOpen } from '@/timers/panel'
import { formatShortcut, useShortcut, withShortcut } from '@/lib/shortcuts'
import { foldIntoPicture } from '@/lib/board-transition'
import { cn } from '@/lib/utils'
import { useTheme, type Theme } from '@/lib/theme'
import { openSettings } from '@/settings/store'
import { useDuplicateBoard, useNewBoard } from '@/home/actions'
import { readBeforeHome } from '@/home/reminders'
import { useFolders, usePlace, useStar } from '@/home/organize'
import { MenuPages } from '@/components/MenuPages'
import { clearRename, goTo } from '@/lib/navigation'
import { placesOf, switchWorkspace } from '@/lib/workspace'
import { topOverlay } from '@/lib/overlays'
import { Scroller } from '@/components/Scroller'

// Boards owned by someone else name the owner, so shared ones stand apart from your own.
function BoardItem({ board }: { board: BoardSummary }) {
  const me = useQuery({ queryKey: ['auth'], queryFn: getAuthStatus }).data?.me
  const foreign = me && board.owner && board.owner.id !== me.id
  return (
    <DropdownMenuRadioItem value={board.id} className="min-w-0">
      <span className="min-w-0 truncate">{board.name}</span>
      {board.public && (
        <Globe className="text-muted-foreground size-3.5 shrink-0" strokeWidth={1.75} />
      )}
      {foreign && (
        <span className="text-muted-foreground ml-auto max-w-24 shrink-0 truncate pl-3 text-caption">
          {board.owner?.name}
        </span>
      )}
    </DropdownMenuRadioItem>
  )
}

const themes = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
] as const

const WORKSPACES = 'Workspaces'
const MENU = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator }

type Props = {
  boards: BoardSummary[]
  /** Admins only: boards nobody shared with them. */
  others?: BoardSummary[]
  current?: BoardSummary
  /** The board was just made: its name opens for typing. */
  renameOnOpen?: boolean
}

export function TopBar({ boards, others = [], current, renameOnOpen = false }: Props) {
  const { theme, setTheme } = useTheme()
  const focusVisible = useFocusVisible()
  const newBoard = useNewBoard()
  const queryClient = useQueryClient()
  const goHome = async (board: string) => {
    const from = window.location.href
    await readBeforeHome(queryClient, board)
    // The person may have gone somewhere else meanwhile.
    if (window.location.href === from) foldIntoPicture(board)
  }
  const folders = useFolders()
  const star = useStar()
  const placeBoard = usePlace()
  const duplicate = useDuplicateBoard()
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [sharing, setSharing] = useState(false)
  const people = useBoardPeople()
  const [deleting, setDeleting] = useState<BoardSummary | null>(null)

  useEffect(() => {
    if (!renameOnOpen || !current) return
    if (canEdit(current.my_role)) setRenaming(true)
    clearRename()
  }, [renameOnOpen, current])

  const me = useQuery({ queryKey: ['auth'], queryFn: getAuthStatus }).data?.me
  const places = me ? placesOf(me) : []
  const otherPlaces = places.filter((place) => place.id !== me?.workspace?.id)
  // The same query as the board's: shown once the board has a vote to look back at.
  const boardId = current?.id ?? ''
  const votes = useQuery({
    queryKey: votesKey(boardId),
    queryFn: () => getVotes(boardId),
    enabled: Boolean(current),
  }).data
  const hasVotes = Boolean(votes?.past.length)
  // Copies exist only on boards a key with full access touched: no item for everyone else.
  const copiesQuery = useQuery({
    queryKey: copiesKey(boardId),
    queryFn: () => listCopies(boardId),
    enabled: Boolean(current && canEdit(current.my_role)),
  })
  const copies = copiesQuery.data
  const [copiesOpen, setCopiesOpen] = useState(false)
  // A demo visitor has no account yet: nothing to share with, no password to come back by.
  const demoUntil = me?.demo_expires_at
  const [leaving, setLeaving] = useState(false)
  const [signingUp, setSigningUp] = useState(false)
  // A reload drops every cached board and task along with the session.
  const logout = useMutation({ mutationFn: signOut, onSuccess: () => window.location.reload() })

  const switchTo = (id: string) => {
    if (id !== me?.workspace?.id) switchWorkspace(id)
  }

  useShortcut('help', () => setShortcutsOpen(true))
  useShortcut('settings', () => openSettings())
  useCommands([
    ...(current
      ? [
          {
            id: 'app:timers',
            title: 'Show reminders',
            group: 'Commands' as const,
            Icon: AlarmClock,
            keywords: 'timers alarms',
            run: () => setTimerPanelOpen(true),
          },
        ]
      : []),
    {
      id: 'app:day',
      title: 'Open My day',
      group: 'Commands',
      Icon: CalendarCheck,
      shortcut: 'day',
      keywords: 'today my tasks overdue due calendar agenda',
      run: () => setMyDay(true),
    },
    {
      id: 'app:focus',
      title: focusVisible ? 'Hide focus timer' : 'Show focus timer',
      group: 'Commands',
      Icon: Timer,
      keywords: 'pomodoro music lofi',
      run: () => setFocusVisible(!focusVisible),
    },
    ...themes.map(({ value, label, Icon }) => ({
      id: `app:theme:${value}`,
      title: `Switch to ${label.toLowerCase()} theme`,
      group: 'Commands' as const,
      Icon,
      keywords: 'appearance mode',
      run: () => setTheme(value),
    })),
    {
      id: 'app:shortcuts',
      title: 'Keyboard shortcuts',
      group: 'Commands',
      Icon: Keyboard,
      shortcut: 'help',
      keywords: 'hotkeys keys help',
      run: () => setShortcutsOpen(true),
    },
    {
      id: 'app:settings',
      title: 'Open settings',
      group: 'Commands',
      Icon: Settings,
      shortcut: 'settings',
      keywords: 'jira token connection preferences profile account',
      run: () => openSettings(),
    },
    ...(demoUntil
      ? []
      : [
          {
            id: 'app:password',
            title: 'Change password',
            group: 'Commands' as const,
            Icon: KeyRound,
            keywords: 'security account',
            run: () => openSettings('security'),
          },
        ]),
    ...(current && !demoUntil
      ? [
          {
            id: 'app:share-board',
            title: 'Share board',
            group: 'Commands' as const,
            Icon: Share2,
            keywords: 'access people members invite',
            run: () => setSharing(true),
          },
        ]
      : []),
    {
      id: 'app:new-board',
      title: 'New board',
      group: 'Commands',
      Icon: Plus,
      keywords: 'create add',
      run: () => newBoard.mutate(),
    },
    ...otherPlaces.map((place) => ({
      id: `app:workspace:${place.id}`,
      title: `Switch to ${place.name}`,
      group: 'Commands' as const,
      Icon: Building2,
      keywords: 'workspace team',
      run: () => switchWorkspace(place.id),
    })),
    ...(current
      ? [
          {
            id: 'app:home',
            title: 'Go to Home',
            group: 'Commands' as const,
            Icon: House,
            keywords: 'all boards list',
            run: () => goHome(current.id),
          },
        ]
      : []),
    ...(current && canEdit(current.my_role)
      ? [
          {
            id: 'app:rename-board',
            title: 'Rename board',
            group: 'Commands' as const,
            Icon: Pencil,
            run: () => setRenaming(true),
          },
        ]
      : []),
    ...[...boards, ...others]
      .filter((board) => board.id !== current?.id)
      .map((board) => ({
        id: `board:${board.id}`,
        title: `Go to board ${board.name}`,
        group: 'Boards' as const,
        Icon: LayoutDashboard,
        keywords: 'open switch',
        run: () => goTo(board.id),
      })),
  ])

  return (
    <div
      ref={topOverlay}
      className={cn(
        'surface-chrome absolute top-4 left-4 z-10 flex items-center gap-1 p-1',
        // On Home it lies on the side column, without a surface of its own.
        !current &&
          'md:bg-tray md:top-0 md:left-0 md:w-[216px] md:flex-wrap md:rounded-none md:border-0 md:p-2 md:shadow-none',
      )}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Main menu" data-tour="main-menu">
            <Menu className="size-[18px]" strokeWidth={1.75} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <MenuPages
            kit={MENU}
            pages={{
              [WORKSPACES]: places.map((place) => (
                <DropdownMenuItem key={place.id} onSelect={() => switchTo(place.id)}>
                  <span className="min-w-0 flex-1 truncate">{place.name}</span>
                  {place.id === me?.workspace?.id && (
                    <Check strokeWidth={1.75} aria-label="Open now" />
                  )}
                </DropdownMenuItem>
              )),
            }}
          >
            {(more) => (
              <>
                {me && (
                  <>
                    <DropdownMenuLabel className="flex flex-col gap-0.5 font-normal">
                      <span className="truncate font-medium">{me.name}</span>
                      {!demoUntil && (
                        <span className="text-muted-foreground truncate text-caption">
                          {me.username}
                        </span>
                      )}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                  </>
                )}
                {otherPlaces.length > 0 && me?.workspace && (
                  <>
                    {more(WORKSPACES, <Building2 strokeWidth={1.75} />, me.workspace.name)}
                    <DropdownMenuSeparator />
                  </>
                )}
                {current && (
                  <DropdownMenuItem onSelect={() => setSearchOpen(true)}>
                    <Search strokeWidth={1.75} />
                    Search
                    <DropdownMenuShortcut>{formatShortcut('search')[0]}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                )}
                {current && (
                  <DropdownMenuItem onSelect={() => setSearchOpen(true, COMMANDS_PREFIX)}>
                    <SquareChevronRight strokeWidth={1.75} />
                    Commands
                    <DropdownMenuShortcut>{formatShortcut('commands')[0]}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => openSettings()}>
                  <Settings strokeWidth={1.75} />
                  Settings
                  <DropdownMenuShortcut>{formatShortcut('settings')[0]}</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setShortcutsOpen(true)}>
                  <Keyboard strokeWidth={1.75} />
                  Keyboard shortcuts
                  <DropdownMenuShortcut>{formatShortcut('help')[0]}</DropdownMenuShortcut>
                </DropdownMenuItem>
                <div className="flex items-center gap-2 py-1 pr-1 pl-2 text-ui">
                  <SunMoon className="size-4" strokeWidth={1.75} />
                  Theme
                  <DropdownMenuRadioGroup
                    aria-label="Theme"
                    value={theme}
                    onValueChange={(value) => setTheme(value as Theme)}
                    className="bg-foreground/7 ml-auto flex rounded-md p-0.5"
                  >
                    {themes.map(({ value, label, Icon }) => (
                      <DropdownMenuRadioItem
                        key={value}
                        value={value}
                        aria-label={label}
                        title={label}
                        // Stays open: the menu itself shows what the choice looks like.
                        onSelect={(event) => event.preventDefault()}
                        className="data-[state=checked]:bg-card data-[state=checked]:shadow-raised text-muted-foreground data-[state=checked]:text-foreground size-6 justify-center rounded-[5px] p-0 [&>[data-slot$=indicator]]:hidden"
                      >
                        <Icon strokeWidth={1.75} />
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </div>
                <DropdownMenuCheckboxItem checked={focusVisible} onCheckedChange={setFocusVisible}>
                  <Timer strokeWidth={1.75} />
                  Focus timer
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => (demoUntil ? setLeaving(true) : logout.mutate())}
                  disabled={logout.isPending}
                >
                  <LogOut strokeWidth={1.75} />
                  Sign out
                </DropdownMenuItem>
              </>
            )}
          </MenuPages>
        </DropdownMenuContent>
      </DropdownMenu>
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      <TrashBoardDialog board={deleting} onOpenChange={(open) => !open && setDeleting(null)} />
      <Dialog open={leaving} onOpenChange={setLeaving}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Leave the demo?</DialogTitle>
            <DialogDescription>
              Without an account your boards cannot be opened again after you sign out. They are
              deleted in a week. Sign up first to keep them.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLeaving(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              Sign out
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {!current && (
        <span className="hidden pr-2 text-title font-semibold tracking-[-0.03em] md:inline">
          tiko
        </span>
      )}
      {current && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Home"
          title="Home"
          onClick={() => goHome(current.id)}
        >
          <House className="size-[18px]" strokeWidth={1.75} />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label="My day"
        title={withShortcut('day')}
        className={cn(!current && 'md:ml-auto')}
        onClick={() => setMyDay(true)}
      >
        <CalendarCheck className="size-[18px]" strokeWidth={1.75} />
      </Button>
      {renaming && current ? (
        <RenameBoardForm board={current} onDone={() => setRenaming(false)} />
      ) : (
        current && (
          // A key may save the first copy while the board is open: asked again on every open.
          <DropdownMenu onOpenChange={(open) => open && void copiesQuery.refetch()}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="max-w-64 text-body font-normal">
                <span className="truncate">{current.name}</span>
                <ChevronDown strokeWidth={1.75} data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              <BoardMenuItems
                kind="dropdown"
                board={current}
                folders={folders}
                actions={{
                  rename: () => setRenaming(true),
                  star: (starred) => star.mutate({ id: current.id, starred }),
                  duplicate: () => duplicate.mutate(current),
                  move: (folderId) => placeBoard.mutate({ id: current.id, folderId }),
                  votes: hasVotes
                    ? () => window.dispatchEvent(new Event(OPEN_VOTES_EVENT))
                    : undefined,
                  copies: copies?.length ? () => setCopiesOpen(true) : undefined,
                  trash: () => setDeleting(current),
                }}
              >
                <DropdownMenuSeparator />
                <Scroller viewportClassName="max-h-64 overflow-x-hidden">
                  <DropdownMenuRadioGroup value={current.id} onValueChange={(id) => goTo(id)}>
                    <DropdownMenuLabel className="text-muted-foreground text-caption font-medium">
                      Boards
                    </DropdownMenuLabel>
                    {boards.map((board) => (
                      <BoardItem key={board.id} board={board} />
                    ))}
                    {others.length > 0 && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="text-muted-foreground text-caption font-medium">
                          Other boards
                        </DropdownMenuLabel>
                        {others.map((board) => (
                          <BoardItem key={board.id} board={board} />
                        ))}
                      </>
                    )}
                  </DropdownMenuRadioGroup>
                </Scroller>
                <DropdownMenuItem onSelect={() => newBoard.mutate()} disabled={newBoard.isPending}>
                  <Plus strokeWidth={1.75} />
                  New board
                </DropdownMenuItem>
              </BoardMenuItems>
            </DropdownMenuContent>
          </DropdownMenu>
        )
      )}
      {current && current.my_role === 'viewer' && (
        <Badge variant="outline" className="text-muted-foreground mx-1">
          View only
        </Badge>
      )}
      {current?.public && (
        <Badge variant="outline" className="text-muted-foreground mx-1">
          Public
        </Badge>
      )}
      {demoUntil && (
        <>
          <DemoMark expiresAt={demoUntil} />
          <Button
            variant="ghost"
            size="sm"
            className="text-body font-normal"
            onClick={() => setSigningUp(true)}
          >
            <UserPlus strokeWidth={1.75} />
            Sign up to keep it
          </Button>
        </>
      )}
      <SignUpDialog open={signingUp} onOpenChange={setSigningUp} />
      {current && copies && (
        <SavedCopiesDialog
          key={current.id}
          board={current}
          copies={copies}
          open={copiesOpen}
          onOpenChange={setCopiesOpen}
        />
      )}
      {current && !demoUntil && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="text-body font-normal"
            onClick={() => setSharing(true)}
          >
            <Share2 strokeWidth={1.75} />
            Share
          </Button>
          <ShareDialog board={current} open={sharing} onOpenChange={setSharing} />
          <Faces people={people} />
        </>
      )}
    </div>
  )
}

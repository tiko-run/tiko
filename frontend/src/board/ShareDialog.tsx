import { handle } from '@/lib/username'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, Copy, Globe, Users, type LucideIcon } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { getAuthStatus } from '@/api/auth'
import {
  findPeople,
  listMembers,
  publicUrl,
  setPublicLink,
  shareBoard,
  shareWithEveryone,
  transferBoard,
  unshareBoard,
  type BoardSummary,
  type Member,
  type ShareRole,
} from '@/api/boards'
import { Confirm } from '@/components/Confirm'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { getSettings } from '@/api/settings'
import { Input } from '@/components/ui/input'
import { Scroller } from '@/components/Scroller'
import { Switch } from '@/components/ui/switch'
import { copyLink } from '@/lib/copy'
import { toastError } from '@/lib/toast'
import { boardHref } from '@/lib/navigation'
import { cn } from '@/lib/utils'

const LABEL = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' } as const
type EveryoneChoice = ShareRole | 'none'
const EVERYONE: Record<EveryoneChoice, string> = {
  none: 'No access',
  viewer: 'Can view',
  editor: 'Can edit',
}
const EVERYONE_MEANS: Record<EveryoneChoice, string> = {
  none: 'Only the people above can open it',
  viewer: 'Every member can open it and look',
  editor: 'Every member can open and change it',
}

function Initial({ name }: { name: string }) {
  return (
    <span className="bg-accent text-accent-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-ui font-medium">
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

function PersonName({ name, username }: { name: string; username: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <span className="truncate font-medium">{name}</span>
      {handle(username) && (
        <span className="text-muted-foreground truncate text-caption">{username}</span>
      )}
    </div>
  )
}

function RoleMenu({
  label,
  children,
  // Puts the arrow on the right edge of the row it ends.
  className = '-mr-1.5',
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={cn('text-muted-foreground', className)}>
          {label}
          <ChevronDown strokeWidth={1.75} data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function MemberRow({
  boardId,
  member,
  manage,
}: {
  boardId: string
  member: Member
  manage: boolean
}) {
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState<'owner' | 'remove' | null>(null)
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['members', boardId] })
    // Someone removed during a search is there to add again.
    void queryClient.invalidateQueries({ queryKey: ['directory', boardId] })
    void queryClient.invalidateQueries({ queryKey: ['boards'] })
  }
  const options = { onSuccess: refresh, onError: toastError }
  const share = useMutation({
    mutationFn: (role: ShareRole) => shareBoard(boardId, member.user.id, role),
    ...options,
  })
  const remove = useMutation({
    mutationFn: () => unshareBoard(boardId, member.user.id),
    ...options,
  })
  const transfer = useMutation({
    mutationFn: () => transferBoard(boardId, member.user.id),
    onSuccess: () => {
      refresh()
      void queryClient.invalidateQueries({ queryKey: ['board', boardId] })
      toast.success(`${member.user.name} now owns this board`)
    },
    onError: toastError,
  })
  return (
    <li className="flex items-center gap-3 py-1.5">
      <Initial name={member.user.name} />
      <PersonName name={member.user.name} username={member.user.username} />
      {member.role === 'owner' || !manage ? (
        <span className="text-muted-foreground text-ui">{LABEL[member.role]}</span>
      ) : (
        <RoleMenu label={LABEL[member.role]}>
          <DropdownMenuRadioGroup
            value={member.role}
            onValueChange={(role) => share.mutate(role as ShareRole)}
          >
            <DropdownMenuRadioItem value="editor">Can edit</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="viewer">Can view</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => setAsking('owner')}>Make owner…</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setAsking('remove')}>
            Remove access…
          </DropdownMenuItem>
        </RoleMenu>
      )}
      <Confirm
        open={asking === 'owner'}
        onOpenChange={() => setAsking(null)}
        title={`Make ${member.user.name} the owner?`}
        action="Make owner"
        onConfirm={() => transfer.mutate()}
      >
        Only the owner shares the board and moves it to the trash. You keep editing it, and only{' '}
        {member.user.name} can give it back.
      </Confirm>
      <Confirm
        open={asking === 'remove'}
        onOpenChange={() => setAsking(null)}
        title={`Remove ${member.user.name}?`}
        action="Remove access"
        destructive
        onConfirm={() => remove.mutate()}
      >
        The board leaves their list at once, also if they have it open.
      </Confirm>
    </li>
  )
}

const SEARCH_DELAY_MS = 250
/** With this many people the list is worth searching for someone who cannot add to it. */
const FIND_FROM = 8
/** Room for a few matches when the board has one or two people. */
const SEARCH_HEIGHT = 240

function GroupLabel({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground pt-1 pb-0.5 text-caption font-medium">{children}</p>
}

/** One field finds people on the board and, for its owner, people to add. */
function People({
  boardId,
  members,
  manage,
  exact,
}: {
  boardId: string
  members: Member[]
  manage: boolean
  /** Strangers share the instance: a person is found by their whole username only. */
  exact: boolean
}) {
  const queryClient = useQueryClient()
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<ShareRole>('editor')
  const [term, setTerm] = useState('')
  const [height, setHeight] = useState(SEARCH_HEIGHT)
  // One search per pause in typing, not per letter.
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [query])
  const found = useQuery({
    queryKey: ['directory', boardId, term],
    // Keeps the last matches on screen while the next letter's search runs, so nothing flickers.
    placeholderData: keepPreviousData,
    queryFn: () => findPeople(term, boardId),
    enabled: manage && term.length > 0,
  })
  const share = useMutation({
    mutationFn: (person: { id: string; name: string }) => shareBoard(boardId, person.id, role),
    onSuccess: (_, person) => {
      setQuery('')
      // At once, so a second click of a double one does not add the next person.
      setTerm('')
      field.current?.focus()
      toast.success(`Shared with ${person.name}`)
      void queryClient.invalidateQueries({ queryKey: ['members', boardId] })
      void queryClient.invalidateQueries({ queryKey: ['directory', boardId] })
    },
    onError: toastError,
  })
  const inside = new Set(members.map((member) => member.user.id))
  const matches = manage
    ? (found.data?.people ?? []).filter((person) => !inside.has(person.id))
    : []
  // The whole list stays until the first matches are here.
  const searching = term.length > 0 && (!manage || !found.isPending)
  // New results start from the top, wherever the list was scrolled.
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [term, searching])
  const needle = term.toLowerCase()
  const shown = searching
    ? members.filter(({ user }) =>
        [user.name, user.username].some((text) => text.toLowerCase().includes(needle)),
      )
    : members
  return (
    <>
      {(manage || members.length >= FIND_FROM) && (
        <div className="relative shrink-0">
          <Input
            ref={field}
            value={query}
            onChange={(event) => {
              // The list keeps one height through a search, so nothing below it moves per letter.
              if (!searching) setHeight(Math.max(list.current?.offsetHeight ?? 0, SEARCH_HEIGHT))
              setQuery(event.target.value)
            }}
            onKeyDown={(event) => {
              // Only a single match: Enter must never share the board with the wrong person.
              const one = term === query.trim() && !found.isPlaceholderData && matches.length === 1
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              if (one && !share.isPending) share.mutate(matches[0])
            }}
            placeholder={
              !manage
                ? 'Find people'
                : exact
                  ? 'Add a person by their username'
                  : 'Add or find people'
            }
            aria-label={manage ? 'Add people' : 'Find people'}
            className={cn('h-9', manage && 'pr-28')}
            // Members load after the dialog opens; typing goes here once the field is there.
            autoFocus={manage}
            autoComplete="off"
            spellCheck={false}
          />
          {manage && (
            <RoleMenu label={LABEL[role]} className="absolute top-1 right-[5px]">
              <DropdownMenuRadioGroup
                value={role}
                onValueChange={(next) => setRole(next as ShareRole)}
              >
                <DropdownMenuRadioItem value="editor">Can edit</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="viewer">Can view</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </RoleMenu>
          )}
        </div>
      )}
      <Scroller
        fade
        viewportRef={list}
        className="max-h-80 min-h-11"
        frameStyle={searching ? { height } : undefined}
        viewportClassName="px-[11px]"
      >
        {searching && found.isError && (
          <p className="text-destructive py-1 text-ui">{found.error.message}</p>
        )}
        {searching && matches.length > 0 && (
          <>
            <GroupLabel>Add to the board</GroupLabel>
            <ul aria-label="Matching people">
              {matches.map((person) => (
                <li key={person.id} className="flex items-center gap-3 py-1.5">
                  <Initial name={person.name} />
                  <PersonName name={person.name} username={person.username} />
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label={`Add ${person.name}`}
                    disabled={share.isPending}
                    onClick={() => share.mutate(person)}
                  >
                    Add
                  </Button>
                </li>
              ))}
            </ul>
          </>
        )}
        {searching && shown.length > 0 && <GroupLabel>Already on the board</GroupLabel>}
        {!searching && members.length >= FIND_FROM && (
          <GroupLabel>{members.length} people</GroupLabel>
        )}
        {shown.length > 0 && (
          <ul aria-label="People on the board">
            {shown.map((member) => (
              <MemberRow key={member.user.id} boardId={boardId} member={member} manage={manage} />
            ))}
          </ul>
        )}
        {searching && !found.isError && matches.length + shown.length === 0 && (
          <p className="text-muted-foreground py-1 text-ui">No one found</p>
        )}
      </Scroller>
    </>
  )
}

const COPIED_MS = 2000

/** Copies an address; where the browser gives no clipboard, the address shows to copy by hand. */
function CopyLink({
  url,
  label,
  action,
  main = false,
  className,
  children,
}: {
  url: string
  label: string
  action: string
  main?: boolean
  className?: string
  /** What stands beside the button until the address has to take the place. */
  children?: ReactNode
}) {
  const [copied, setCopied] = useState(false)
  const [byHand, setByHand] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const copy = async () => {
    if (!(await copyLink(url, field.current))) return setByHand(true)
    setCopied(true)
    setTimeout(() => setCopied(false), COPIED_MS)
  }
  return (
    <div className={cn('relative flex items-center gap-3', className)}>
      {/* There from the start: the text has to be selected in the click that failed to copy. */}
      <Input
        ref={field}
        readOnly
        value={url}
        aria-label={label}
        tabIndex={byHand ? 0 : -1}
        className={byHand ? 'flex-1 font-mono text-caption' : 'sr-only'}
        onFocus={(event) => event.target.select()}
      />
      {!byHand && children}
      <Button
        variant={main ? 'default' : 'outline'}
        size={main ? 'default' : 'sm'}
        onClick={() => void copy()}
      >
        {copied ? <Check strokeWidth={1.75} /> : <Copy strokeWidth={1.75} />}
        {/* Both words hold the width, so the button does not change under the pointer. */}
        <span className="grid justify-items-center *:[grid-area:1/1]">
          <span className={cn(copied && 'invisible')}>{action}</span>
          <span className={cn(!copied && 'invisible')}>Copied</span>
        </span>
      </Button>
    </div>
  )
}

function AccessIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="bg-popover flex size-8 shrink-0 items-center justify-center rounded-full">
      <Icon className="text-muted-foreground size-4" strokeWidth={1.75} />
    </span>
  )
}

function Everyone({
  boardId,
  manage,
  role,
  demo,
}: {
  boardId: string
  manage: boolean
  role: EveryoneChoice
  demo: boolean
}) {
  const queryClient = useQueryClient()
  const change = useMutation({
    mutationFn: (choice: EveryoneChoice) =>
      shareWithEveryone(boardId, choice === 'none' ? null : choice),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['members', boardId] }),
    onError: toastError,
  })
  return (
    <section className="flex items-center gap-3" aria-label="Everyone in this workspace">
      <AccessIcon icon={Users} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">Everyone in this workspace</span>
        <span className="text-muted-foreground text-caption">{EVERYONE_MEANS[role]}</span>
      </div>
      {manage ? (
        <RoleMenu label={EVERYONE[role]}>
          <DropdownMenuRadioGroup
            value={role}
            onValueChange={(choice) => change.mutate(choice as EveryoneChoice)}
          >
            {(Object.keys(EVERYONE) as EveryoneChoice[])
              // A role given before the demo was turned on can only be taken away.
              .filter((choice) => !demo || choice === 'none' || choice === role)
              .map((choice) => (
                <DropdownMenuRadioItem key={choice} value={choice}>
                  {EVERYONE[choice]}
                </DropdownMenuRadioItem>
              ))}
          </DropdownMenuRadioGroup>
        </RoleMenu>
      ) : (
        <span className="text-muted-foreground text-ui">{EVERYONE[role]}</span>
      )}
    </section>
  )
}

function Guests({
  boardId,
  manage,
  isPublic,
  token,
}: {
  boardId: string
  manage: boolean
  isPublic: boolean
  token: string | null
}) {
  const queryClient = useQueryClient()
  const [closing, setClosing] = useState(false)
  const allowed = useQuery({ queryKey: ['settings'], queryFn: getSettings }).data?.public_links
  const toggle = useMutation({
    mutationFn: (next: boolean) => setPublicLink(boardId, next),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['members', boardId] })
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
    },
    onError: toastError,
  })
  return (
    <section className="flex flex-col" aria-label="Public link">
      <div className="flex items-center gap-3">
        <AccessIcon icon={Globe} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium">Guests</span>
          <span className="text-muted-foreground text-caption">
            {allowed === false
              ? 'An admin switched public links off on this tiko.'
              : 'View only, by public link, no account'}
          </span>
        </div>
        {manage ? (
          <Switch
            aria-label="Public link"
            checked={isPublic}
            // Turning a link off stays possible while new ones are forbidden.
            disabled={toggle.isPending || (allowed === false && !isPublic)}
            onCheckedChange={(next) => (next ? toggle.mutate(true) : setClosing(true))}
          />
        ) : (
          <span className="text-muted-foreground text-ui">{isPublic ? 'On' : 'Off'}</span>
        )}
      </div>
      {/* Its line is kept while the link is off, so the switch moves nothing. */}
      {manage && (
        <div className="flex min-h-7 items-center pl-11">
          {token ? (
            <CopyLink
              url={publicUrl(token)}
              label="Public link address"
              action="Copy public link"
              className="motion-fade flex-1"
            >
              <TasksNote />
            </CopyLink>
          ) : (
            <TasksNote />
          )}
        </div>
      )}
      <Confirm
        open={closing}
        onOpenChange={setClosing}
        title="Turn the public link off?"
        action="Turn off"
        destructive
        onConfirm={() => toggle.mutate(false)}
      >
        The address stops working for good. Turning the link on again makes a new one, and you would
        have to send it to everyone again.
      </Confirm>
    </section>
  )
}

function TasksNote() {
  return <span className="text-muted-foreground flex-1 text-caption">Tasks as keys only</span>
}

/** Who has access to a board; its owner (or an admin) changes it here. */
export function ShareDialog({
  board,
  open,
  onOpenChange,
}: {
  board: BoardSummary
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const manage = board.my_role === 'owner'
  const members = useQuery({
    queryKey: ['members', board.id],
    queryFn: () => listMembers(board.id),
    enabled: open,
  })
  const everyoneRole: EveryoneChoice = members.data?.everyone_role ?? 'none'
  const demo = useQuery({ queryKey: ['auth'], queryFn: getAuthStatus }).data?.demo ?? false
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Pinned from the top like the search palette: a search grows down, the window stays. */}
      <DialogContent
        className="no-scrollbar top-[12%] flex max-h-[calc(88dvh-1rem)] translate-y-0 flex-col gap-3 overflow-y-auto sm:max-w-[480px]"
        {...(manage && { 'aria-describedby': undefined })}
        // The owner opens Share to add someone, so typing goes to that field.
        onOpenAutoFocus={(event) => {
          const dialog = event.currentTarget as HTMLElement
          const field = dialog.querySelector<HTMLElement>('input[aria-label="Add people"]')
          event.preventDefault()
          const target = field ?? dialog
          target.focus()
        }}
      >
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle className="truncate leading-5">Share {board.name}</DialogTitle>
          {!manage && (
            <DialogDescription>Only the owner can change who has access.</DialogDescription>
          )}
        </DialogHeader>
        {members.isError && <p className="text-destructive text-ui">{members.error.message}</p>}
        {members.data && (
          <>
            <People
              boardId={board.id}
              members={members.data.members}
              manage={manage}
              exact={demo}
            />
            <div className="bg-muted flex shrink-0 flex-col gap-3 rounded-lg px-[11px] py-2.5">
              {/* Where anyone can sign up "everyone" would be strangers; the server refuses it. */}
              {!(demo && everyoneRole === 'none') && (
                <Everyone boardId={board.id} manage={manage} role={everyoneRole} demo={demo} />
              )}
              <Guests
                boardId={board.id}
                manage={manage}
                isPublic={members.data.public}
                token={members.data.public_token}
              />
            </div>
          </>
        )}
        <CopyLink
          url={`${window.location.origin}${boardHref(board.id)}`}
          label="Board link address"
          action="Copy link"
          main
          className="shrink-0"
        >
          <span className="text-muted-foreground flex-1 text-caption">
            Opens for people who have access
          </span>
        </CopyLink>
      </DialogContent>
    </Dialog>
  )
}

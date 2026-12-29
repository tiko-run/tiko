import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronDown, Copy, Globe, Users } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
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
import { Switch } from '@/components/ui/switch'
import { copyLink } from '@/lib/copy'
import { toastError } from '@/lib/toast'
import { boardHref } from '@/lib/navigation'

const LABEL = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' } as const
type EveryoneChoice = ShareRole | 'none'
const EVERYONE: Record<EveryoneChoice, string> = {
  none: 'No access',
  viewer: 'Can view',
  editor: 'Can edit',
}

function Initial({ name }: { name: string }) {
  return (
    <span className="bg-accent text-accent-foreground flex size-8 shrink-0 items-center justify-center rounded-full text-ui font-medium">
      {name.slice(0, 1).toUpperCase()}
    </span>
  )
}

function RoleMenu({
  label,
  children,
  disabled,
}: {
  label: string
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button variant="ghost" size="sm" className="text-muted-foreground -mr-2.5">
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
    <li className="flex items-center gap-3 py-2">
      <Initial name={member.user.name} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{member.user.name}</span>
        <span className="text-muted-foreground truncate text-caption">{member.user.username}</span>
      </div>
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

function AddPeople({
  boardId,
  members,
  exact,
}: {
  boardId: string
  members: Member[]
  /** Strangers share the instance: a person is found by their whole username only. */
  exact: boolean
}) {
  const queryClient = useQueryClient()
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<ShareRole>('editor')
  const [term, setTerm] = useState('')
  // One search per pause in typing, not per letter.
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), SEARCH_DELAY_MS)
    return () => clearTimeout(timer)
  }, [query])
  const found = useQuery({
    queryKey: ['directory', term],
    // Keeps the last matches on screen while the next letter's search runs, so nothing flickers.
    placeholderData: keepPreviousData,
    queryFn: () => findPeople(term),
    enabled: term.length > 0,
  })
  const share = useMutation({
    mutationFn: (person: { id: string; name: string }) => shareBoard(boardId, person.id, role),
    onSuccess: (_, person) => {
      setQuery('')
      toast.success(`Shared with ${person.name}`)
      void queryClient.invalidateQueries({ queryKey: ['members', boardId] })
    },
    onError: toastError,
  })
  const inside = new Set(members.map((member) => member.user.id))
  const matches = (found.data?.people ?? []).filter((person) => !inside.has(person.id))
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Only a single match: Enter must never share the board with the wrong person.
            const one = term === query.trim() && matches.length === 1
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            if (one && !share.isPending) share.mutate(matches[0])
          }}
          placeholder={exact ? 'Add a person by their username' : 'Add people by name or username'}
          aria-label="Add people"
          // Members load after the dialog opens; typing goes here once the field is there.
          autoFocus
          autoComplete="off"
          spellCheck={false}
        />
        <RoleMenu label={LABEL[role]}>
          <DropdownMenuRadioGroup value={role} onValueChange={(next) => setRole(next as ShareRole)}>
            <DropdownMenuRadioItem value="editor">Can edit</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="viewer">Can view</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </RoleMenu>
      </div>
      {term && found.isError && <p className="text-destructive text-ui">{found.error.message}</p>}
      {term && found.isSuccess && (
        <ul className="rounded-md border p-1" aria-label="Matching people">
          {matches.length === 0 && (
            <li className="text-muted-foreground px-2 py-1.5 text-ui">No one to add</li>
          )}
          {matches.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                onClick={() => share.mutate(person)}
                className="hover:bg-accent focus-visible:bg-accent flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left outline-none"
              >
                <span className="font-medium">{person.name}</span>
                <span className="text-muted-foreground text-caption">{person.username}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const COPIED_MS = 2000

/** A read-only address with a Copy button; the field is there to copy by hand when the clipboard is not. */
function CopyField({ url, label }: { url: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const copy = async () => {
    if (!(await copyLink(url, field.current))) return
    setCopied(true)
    setTimeout(() => setCopied(false), COPIED_MS)
  }
  return (
    <div className="flex items-center gap-2">
      <Input
        ref={field}
        readOnly
        value={url}
        aria-label={label}
        className="font-mono text-caption"
        onFocus={(event) => event.target.select()}
      />
      <Button variant="outline" size="sm" onClick={() => void copy()}>
        {copied ? <Check strokeWidth={1.75} /> : <Copy strokeWidth={1.75} />}
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}

function PublicLink({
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
    <section className="flex flex-col gap-2 border-t pt-3" aria-label="Public link">
      <div className="flex items-center gap-3">
        <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full">
          <Globe className="text-muted-foreground size-4" strokeWidth={1.75} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium">Public link</span>
          <span className="text-muted-foreground text-caption">
            {allowed === false
              ? 'An admin switched public links off on this tiko.'
              : 'For people without an account: anyone with the link can view, no sign-in. Tracker tasks show only their key.'}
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
      {manage && token && <CopyField url={publicUrl(token)} label="Public link address" />}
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
  const queryClient = useQueryClient()
  const manage = board.my_role === 'owner'
  const members = useQuery({
    queryKey: ['members', board.id],
    queryFn: () => listMembers(board.id),
    enabled: open,
  })
  const everyone = useMutation({
    mutationFn: (choice: EveryoneChoice) =>
      shareWithEveryone(board.id, choice === 'none' ? null : choice),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['members', board.id] }),
    onError: toastError,
  })
  const everyoneRole: EveryoneChoice = members.data?.everyone_role ?? 'none'
  const demo = useQuery({ queryKey: ['auth'], queryFn: getAuthStatus }).data?.demo ?? false
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Pinned from the top like the search palette: the match list grows down, the window stays. */}
      <DialogContent
        className="top-[18%] translate-y-0 gap-4 sm:max-w-[480px]"
        // The owner opens Share to add someone; the board link above is not where typing goes.
        onOpenAutoFocus={(event) => {
          const dialog = event.currentTarget as HTMLElement
          const field = dialog.querySelector<HTMLElement>('input[aria-label="Add people"]')
          event.preventDefault()
          const target = field ?? dialog
          target.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>Share {board.name}</DialogTitle>
          <DialogDescription>
            {manage
              ? 'People you add find the board in their list.'
              : 'Only the owner can change who has access.'}
          </DialogDescription>
        </DialogHeader>
        <section className="flex flex-col gap-1.5" aria-label="Board link">
          <span className="text-muted-foreground text-caption">
            Link to this board. It opens for the people who have access.
          </span>
          <CopyField
            url={`${window.location.origin}${boardHref(board.id)}`}
            label="Board link address"
          />
        </section>
        {manage && members.data && (
          <AddPeople boardId={board.id} members={members.data.members} exact={demo} />
        )}
        {members.isError && <p className="text-destructive text-ui">{members.error.message}</p>}
        {members.data && (
          <ul className="-my-2 flex flex-col">
            {members.data.members.map((member) => (
              <MemberRow key={member.user.id} boardId={board.id} member={member} manage={manage} />
            ))}
            {/* Where anyone can sign up "everyone" would be strangers; the server refuses it. */}
            {!(demo && everyoneRole === 'none') && (
              <li className="flex items-center gap-3 border-t py-2">
                <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full">
                  <Users className="text-muted-foreground size-4" strokeWidth={1.75} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-medium">Everyone in this workspace</span>
                  <span className="text-muted-foreground text-caption">
                    Everyone in this workspace finds it in their list
                  </span>
                </div>
                {manage ? (
                  <RoleMenu label={EVERYONE[everyoneRole]}>
                    <DropdownMenuRadioGroup
                      value={everyoneRole}
                      onValueChange={(choice) => everyone.mutate(choice as EveryoneChoice)}
                    >
                      {(Object.keys(EVERYONE) as EveryoneChoice[])
                        // A role given before the demo was turned on can only be taken away.
                        .filter((choice) => !demo || choice === 'none' || choice === everyoneRole)
                        .map((choice) => (
                          <DropdownMenuRadioItem key={choice} value={choice}>
                            {EVERYONE[choice]}
                          </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                  </RoleMenu>
                ) : (
                  <span className="text-muted-foreground text-ui">{EVERYONE[everyoneRole]}</span>
                )}
              </li>
            )}
          </ul>
        )}
        {members.data && (
          <PublicLink
            boardId={board.id}
            manage={manage}
            isPublic={members.data.public}
            token={members.data.public_token}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

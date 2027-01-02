import { handle } from '@/lib/username'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Ellipsis, UserPlus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { handOver, type Me } from '@/api/auth'
import {
  changeRole,
  createInvite,
  listPeople,
  removePerson,
  revokeInvite,
  type Invite,
  type Person,
} from '@/api/people'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { copyLink } from '@/lib/copy'
import { toastError } from '@/lib/toast'
import { Confirm } from '@/settings/sections/Confirm'
import { DeleteWorkspace } from '@/settings/sections/DeleteWorkspace'
import { Permissions } from '@/settings/sections/Sharing'
import { WorkspaceName } from '@/settings/sections/WorkspaceName'
import { WorkspaceUsage } from '@/settings/sections/WorkspaceUsage'
import { PanelList, SectionHeader } from '@/settings/sections/Section'
import { formatDue } from '@/timers/time'

const PEOPLE = ['people']

export type Link = { invite: Invite; url: string }

export function LinkBox({ link, onDone }: { link: Link; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  const full = new URL(link.url, window.location.origin).toString()
  const what =
    link.invite.kind === 'invite'
      ? `Invite link for a new ${link.invite.role}.`
      : `Password reset link for ${link.invite.username}.`
  const field = useRef<HTMLInputElement>(null)
  // The box sits at the top of a long list: focus brings it into view. Already focused, the
  // field gets no focus event for a new link, so it is selected here too.
  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [full])
  const copy = async () => {
    if (await copyLink(full, field.current)) setCopied(true)
  }
  return (
    <div className="bg-accent/60 flex flex-col gap-2 rounded-md border p-3">
      <p className="text-ui">
        {what} Send it in a chat. It works once, until{' '}
        {formatDue(Date.parse(link.invite.expires_at))}, and is not shown again.
      </p>
      <div className="flex gap-2">
        <Input
          ref={field}
          readOnly
          value={full}
          aria-label="Link"
          onFocus={(event) => event.target.select()}
          className="font-mono text-caption"
        />
        <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>
          {copied ? <Check strokeWidth={1.75} /> : <Copy strokeWidth={1.75} />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <div>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Done
        </Button>
      </div>
    </div>
  )
}

export function lastSeen(person: { last_sign_in_at: string | null }) {
  if (!person.last_sign_in_at) return 'Never signed in'
  return `Last signed in ${formatDue(Date.parse(person.last_sign_in_at))}`
}

function RemoveDialog({
  person,
  onOpenChange,
}: {
  person: Person | null
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: (id: string) => removePerson(id),
    onSuccess: () => {
      toast.success(`${person?.name} removed`)
      onOpenChange(false)
      // Their boards are the admin's now.
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
    },
    onError: toastError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: PEOPLE }),
  })
  return (
    <Confirm
      open={person !== null}
      onOpenChange={onOpenChange}
      title={`Remove ${person?.name} from the workspace?`}
      action="Remove"
      pending={remove.isPending}
      onConfirm={() => person && remove.mutate(person.id)}
    >
      They keep their account and can come back with an invite link. Boards they own move to you;
      their other members stay.
    </Confirm>
  )
}

function HandOverDialog({
  person,
  onOpenChange,
}: {
  person: Person | null
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const pass = useMutation({
    mutationFn: (id: string) => handOver(id),
    onSuccess: () => {
      toast.success(`${person?.name} is now the owner`)
      onOpenChange(false)
    },
    onError: toastError,
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['auth'] })
      void queryClient.invalidateQueries({ queryKey: PEOPLE })
    },
  })
  return (
    <Confirm
      open={person !== null}
      onOpenChange={onOpenChange}
      title={`Make ${person?.name} the owner?`}
      action="Make owner"
      destructive={false}
      pending={pass.isPending}
      onConfirm={() => person && pass.mutate(person.id)}
    >
      They become an admin nobody else can remove, and only they can pass the workspace on. You stay
      an admin.
    </Confirm>
  )
}

function PersonRow({
  person,
  me,
  mine,
  onRemove,
  onHandOver,
}: {
  person: Person
  me: Me
  /** The person looking owns the workspace. */
  mine: boolean
  onRemove: (person: Person) => void
  onHandOver: (person: Person) => void
}) {
  const queryClient = useQueryClient()
  const change = useMutation({
    mutationFn: (role: Person['role']) => changeRole(person.id, role),
    onSuccess: (_, role) =>
      toast.success(`${person.name} is now ${role === 'admin' ? 'an admin' : 'a member'}`),
    onError: toastError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: PEOPLE }),
  })
  return (
    <li className="flex items-center gap-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className={person.disabled ? 'text-muted-foreground truncate' : 'truncate'}>
          <span className="font-medium">{person.name}</span>
          {person.id === me.id && <span className="text-muted-foreground"> (you)</span>}
        </span>
        <span className="text-muted-foreground truncate text-caption">
          {[handle(person.username, person.email), lastSeen(person)].filter(Boolean).join(' · ')}
        </span>
      </div>
      {person.disabled && <Badge variant="outline">Disabled</Badge>}
      {person.role === 'admin' && (
        <Badge variant="secondary">{person.owner ? 'Owner' : 'Admin'}</Badge>
      )}
      {/* The owner stays as they are until they hand the workspace over. */}
      {person.owner ? (
        <span className="-mr-1.5 w-7 shrink-0" />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* Pulled out by its inner padding, so the dots line up with the Invite button. */}
            <Button
              variant="ghost"
              size="icon-sm"
              className="-mr-1.5"
              aria-label={`Actions for ${person.name}`}
            >
              <Ellipsis strokeWidth={1.75} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem
              onSelect={() => change.mutate(person.role === 'admin' ? 'member' : 'admin')}
            >
              {person.role === 'admin' ? 'Make member' : 'Make admin'}
            </DropdownMenuItem>
            {mine && !person.disabled && (
              <DropdownMenuItem onSelect={() => onHandOver(person)}>Make owner…</DropdownMenuItem>
            )}
            {person.id !== me.id && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => onRemove(person)}>
                  Remove from workspace
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  )
}

function InviteRow({ invite }: { invite: Invite }) {
  const queryClient = useQueryClient()
  const revoke = useMutation({
    mutationFn: () => revokeInvite(invite.id),
    onSuccess: () => toast.success('Link revoked'),
    onError: toastError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: PEOPLE }),
  })
  const what =
    invite.kind === 'invite' ? `Invite as ${invite.role}` : `Password reset for ${invite.username}`
  return (
    <li className="flex items-center gap-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{what}</span>
        <span className="text-muted-foreground text-caption">
          Expires {formatDue(Date.parse(invite.expires_at))}
        </span>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="-mr-2.5"
        onClick={() => revoke.mutate()}
        disabled={revoke.isPending}
      >
        Revoke
      </Button>
    </li>
  )
}

export function People({ me }: { me: Me }) {
  const queryClient = useQueryClient()
  const people = useQuery({ queryKey: PEOPLE, queryFn: listPeople })
  const [link, setLink] = useState<Link | null>(null)
  const [removing, setRemoving] = useState<Person | null>(null)
  const [heir, setHeir] = useState<Person | null>(null)
  const mine = !!people.data?.people.some((person) => person.owner && person.id === me.id)
  const invite = useMutation({
    mutationFn: createInvite,
    onSuccess: (created) => {
      setLink(created)
      void queryClient.invalidateQueries({ queryKey: PEOPLE })
    },
    onError: toastError,
  })
  return (
    <div className="flex flex-col gap-6">
      <SectionHeader
        title="People and access"
        action={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button disabled={invite.isPending}>
                <UserPlus strokeWidth={1.75} />
                Invite
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => invite.mutate('member')}>
                As member
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => invite.mutate('admin')}>As admin</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      {link && <LinkBox link={link} onDone={() => setLink(null)} />}
      {people.isPending && <p className="late text-muted-foreground text-ui">Loading…</p>}
      {people.isError && (
        <Alert variant="destructive">
          <AlertDescription>{people.error.message}</AlertDescription>
        </Alert>
      )}
      {people.isSuccess && (
        <>
          <PanelList aria-label="People">
            {people.data.people.map((person) => (
              <PersonRow
                key={person.id}
                person={person}
                me={me}
                mine={mine}
                onRemove={setRemoving}
                onHandOver={setHeir}
              />
            ))}
          </PanelList>
          {people.data.invites.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-ui font-semibold">Open links</h3>
              <PanelList>
                {people.data.invites.map((item) => (
                  <InviteRow key={item.id} invite={item} />
                ))}
              </PanelList>
            </section>
          )}
        </>
      )}
      <WorkspaceName me={me} />
      <WorkspaceUsage />
      <Permissions />
      {mine && <DeleteWorkspace me={me} />}
      <HandOverDialog person={heir} onOpenChange={(open) => !open && setHeir(null)} />
      <RemoveDialog person={removing} onOpenChange={(open) => !open && setRemoving(null)} />
    </div>
  )
}

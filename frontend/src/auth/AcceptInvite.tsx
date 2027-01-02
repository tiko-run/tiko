import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type ComponentProps, type FormEvent } from 'react'
import { signOut, type Me, type Place, type Ways } from '@/api/auth'
import { ApiError } from '@/api/client'
import { acceptInvite, joinInvite, openInvite, type InviteInfo } from '@/api/people'
import { DoorCard } from '@/auth/DoorCard'
import { SignIn } from '@/auth/SignIn'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { signInGoesOn } from '@/lib/came-back'
import { replacePage } from '@/lib/page-load'
import { placesOf, workspaceHref } from '@/lib/workspace'

export type InviteLink = { kind: 'invite' | 'reset'; token: string }

type Auth = { isPending: boolean; data?: { signed_in: boolean; me: Me | null; ways?: Ways } }

/** `?invite=<token>` or `?reset=<token>` from the address, if the page was opened by a link. */
export function readInviteLink(): InviteLink | null {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.search)
  const invite = params.get('invite')
  if (invite) return { kind: 'invite', token: invite }
  const reset = params.get('reset')
  return reset ? { kind: 'reset', token: reset } : null
}

// A full load drops whatever session and cache the browser had before the link.
function leave() {
  const url = new URL(window.location.href)
  url.searchParams.delete('invite')
  url.searchParams.delete('reset')
  window.location.replace(url)
}

function Field({
  id,
  label,
  hint,
  ...props
}: { id: string; label: string; hint?: string } & ComponentProps<typeof Input>) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
      {hint && <p className="text-muted-foreground text-ui">{hint}</p>}
    </div>
  )
}

// Someone with no other workspace is taken from there to the plain address.
const enter = (place: Pick<Place, 'id'>) => replacePage(workspaceHref(place.id))

function asRole(info: InviteInfo) {
  return info.role === 'admin' ? ' as an admin' : ''
}

/** Signed in already: the invite takes the account the person has. */
function JoinForm({ token, info, me }: { token: string; info: InviteInfo; me: Me }) {
  const queryClient = useQueryClient()
  const join = useMutation({ mutationFn: () => joinInvite(token), onSuccess: enter })
  const other = useMutation({
    mutationFn: signOut,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['auth'] }),
  })
  const to = info.workspace
  const joined = placesOf(me).find((place) => place.id === to?.id)
  if (joined || me.demo_expires_at) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-body">
          {joined
            ? `You are already in ${to?.name ?? 'this workspace'}.`
            : `Sign up to join ${to?.name ?? 'a workspace'}: the link works after that too.`}
        </p>
        <div>
          <Button variant="outline" size="sm" onClick={() => (joined ? enter(joined) : leave())}>
            Open tiko
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-body">
        You are invited to {to?.name ?? 'a workspace'}
        {asRole(info)}. Join as {me.name}?
      </p>
      <Button disabled={join.isPending} onClick={() => join.mutate()}>
        Join
      </Button>
      {join.isError && <p className="text-destructive text-sm">{join.error.message}</p>}
      <p className="text-muted-foreground text-center text-ui">
        Not {me.name}?{' '}
        <Button
          variant="link"
          className="h-auto p-0 text-ui"
          disabled={other.isPending}
          onClick={() => other.mutate()}
        >
          Sign out
        </Button>
      </p>
    </div>
  )
}

function AcceptForm({
  token,
  info,
  onSignIn,
}: {
  token: string
  info: InviteInfo
  onSignIn: () => void
}) {
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const isInvite = info.kind === 'invite'
  const accept = useMutation({
    mutationFn: () =>
      acceptInvite(
        token,
        isInvite ? { username: username.trim(), name: name.trim(), password } : { password },
      ),
    onSuccess: leave,
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    accept.mutate()
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {!isInvite && (
        <p className="text-muted-foreground text-body">Set a new password for {info.username}.</p>
      )}
      {isInvite && (
        <>
          <Field
            id="invite-name"
            label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            maxLength={64}
            required
            autoFocus
          />
          <Field
            id="invite-username"
            label="Username"
            hint="Letters, digits, dot, dash and underscore."
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            minLength={3}
            maxLength={32}
            required
          />
        </>
      )}
      {!isInvite && (
        <input type="text" value={info.username ?? ''} autoComplete="username" readOnly hidden />
      )}
      <Field
        id="invite-password"
        label={isInvite ? 'Password' : 'New password'}
        hint="At least 10 characters."
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoComplete="new-password"
        minLength={10}
        maxLength={1024}
        required
        autoFocus={!isInvite}
      />
      <Button type="submit" disabled={accept.isPending}>
        {isInvite ? 'Join tiko' : 'Set password'}
      </Button>
      {accept.isError && <p className="text-destructive text-sm">{accept.error.message}</p>}
      {isInvite && (
        <p className="text-muted-foreground text-center text-ui">
          Already have an account?{' '}
          <Button type="button" variant="link" className="h-auto p-0 text-ui" onClick={onSignIn}>
            Sign in
          </Button>
        </p>
      )}
    </form>
  )
}

/** The page an invite or password reset link opens, before or instead of signing in. */
export function AcceptInvite({ link, auth }: { link: InviteLink; auth: Auth }) {
  const queryClient = useQueryClient()
  const [signingIn, setSigningIn] = useState(signInGoesOn)
  const [typing, setTyping] = useState(false)
  const info = useQuery({
    queryKey: ['invite', link.token],
    queryFn: () => openInvite(link.token),
    retry: false,
  })
  const me = auth.data?.signed_in ? auth.data.me : null
  // Someone who joined already and clicks the invite again is let in, not told it expired. The
  // server names the workspace only to people who are in it.
  const led =
    me && info.error instanceof ApiError && info.error.code === 'invite_expired'
      ? info.error.details.workspace
      : undefined
  const usedByMe = typeof led === 'string' ? led : null
  useEffect(() => {
    if (usedByMe) enter({ id: usedByMe })
  }, [usedByMe])
  const signedIn = () => {
    setSigningIn(false)
    void queryClient.invalidateQueries({ queryKey: ['auth'] })
    // Somebody new came in by the invite itself, which is used up by that.
    void queryClient.invalidateQueries({ queryKey: ['invite'] })
  }
  const ways = auth.data?.ways
  if (signingIn && !me) return <SignIn ways={ways} invite={link.token} onSignedIn={signedIn} />
  if (info.isSuccess && info.data.kind === 'invite' && !auth.isPending && !me)
    return (
      <SignIn
        ways={ways}
        invite={link.token}
        onSignedIn={signedIn}
        intro={
          <p className="text-muted-foreground text-body">
            You are invited to {info.data.workspace?.name ?? 'tiko'}
            {asRole(info.data)}. Pick how you sign in.
          </p>
        }
      >
        {typing || !(ways?.mail || ways?.services.length) ? (
          <AcceptForm token={link.token} info={info.data} onSignIn={() => setSigningIn(true)} />
        ) : (
          <p className="text-center text-ui">
            <Button type="button" variant="link" size="inline" onClick={() => setTyping(true)}>
              Use a username and password
            </Button>
          </p>
        )}
      </SignIn>
    )
  const invite = info.data?.kind === 'invite'
  return (
    <DoorCard>
      {(info.isPending || (invite && auth.isPending)) && (
        <p className="text-muted-foreground text-body">Checking the link…</p>
      )}
      {info.isError && !usedByMe && (
        <div className="flex flex-col gap-3">
          <p className="text-body">{info.error.message}</p>
          <div>
            <Button variant="outline" size="sm" onClick={leave}>
              {me ? 'Open tiko' : 'Go to sign in'}
            </Button>
          </div>
        </div>
      )}
      {info.isSuccess && invite && me && <JoinForm token={link.token} info={info.data} me={me} />}
      {info.isSuccess && !invite && (
        <AcceptForm token={link.token} info={info.data} onSignIn={() => setSigningIn(true)} />
      )}
    </DoorCard>
  )
}

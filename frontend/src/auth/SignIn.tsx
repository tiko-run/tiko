import { useMutation } from '@tanstack/react-query'
import { LogIn, Mail } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { ApiError } from '@/api/client'
import { signIn, type Ways } from '@/api/auth'
import { DemoStart } from '@/auth/DemoStart'
import { DoorCard } from '@/auth/DoorCard'
import { FlowSignIn } from '@/auth/FlowSignIn'
import { MailForm } from '@/auth/MailForm'
import { rememberSignIn } from '@/auth/NewPassword'
import { ServiceButtons } from '@/auth/ServiceButtons'
import { serviceRefusal } from '@/auth/services'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { takeSaid, type Said } from '@/lib/came-back'
import { openFirstBoard } from '@/lib/navigation'

const FIRST_PASSWORD_GUIDE = 'https://docs.tiko.run/security/#the-first-password'

function message(error: Error) {
  if (!(error instanceof ApiError)) return error.message
  if (error.code === 'invalid_credentials') return 'Wrong username or password.'
  if (error.code === 'account_disabled') return 'This account is disabled. Ask your admin.'
  if (error.code === 'too_many_attempts')
    return `Too many wrong passwords. Try again in ${error.retryAfter ?? 60} s.`
  return error.message
}

type Props = {
  onSignedIn: () => void
  demo?: boolean
  /** How else people sign in here. */
  ways?: Ways
  /** Lets somebody new in, by whatever way they pick. */
  invite?: string
  /** Said above it all, in place of the title. */
  intro?: ReactNode
  /** In place of the username and the password. */
  children?: ReactNode
}

export function SignIn({ onSignedIn, demo = false, ways, invite, intro, children }: Props) {
  const mail = ways?.mail ?? false
  const [byMail, setByMail] = useState(false)
  // Stays in the address until the code is in, so a reload comes back to it.
  const [flow, setFlow] = useState(() => new URLSearchParams(window.location.search).get('flow'))
  const [[why, service], setRefusal] = useState(() => takeSaid('sign_in_error', 'service'))
  const wait = (id: string) => {
    const url = new URL(window.location.href)
    url.searchParams.set('flow', id)
    window.history.replaceState(window.history.state, '', url)
    setFlow(id)
  }
  // Back from the small window of a service; this page stayed where it was.
  const back = (said: Said) => {
    setRefusal([said.sign_in_error ?? null, said.service ?? null])
    if (said.flow) {
      wait(said.flow)
    } else if (!said.sign_in_error) onSignedIn()
  }
  const login = useMutation({
    mutationFn: signIn,
    onSuccess: (_, credentials) => {
      rememberSignIn(credentials.password)
      onSignedIn()
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    // Read from the fields: browser autofill shows values that no change event has reported yet.
    const form = new FormData(event.currentTarget as HTMLFormElement)
    const username = String(form.get('username') ?? '').trim()
    const password = String(form.get('password') ?? '')
    if (username && password) login.mutate({ username, password })
  }
  // The demo button has an address of its own; everything else is the sign-in form.
  if (demo && /^\/demo\/?$/.test(window.location.pathname)) {
    const started = () => {
      // Home takes the button's place, so a reload or Back never lands on it again.
      window.history.replaceState(null, '', '/')
      openFirstBoard()
      onSignedIn()
    }
    return <DemoStart onStarted={started} />
  }
  if (flow) {
    const leave = (then: () => void) => () => {
      takeSaid('flow')
      then()
    }
    return (
      <FlowSignIn
        flow={flow}
        open={ways?.sign_up === 'open' || !!invite}
        onSignedIn={leave(onSignedIn)}
        onBack={leave(() => setFlow(null))}
      />
    )
  }
  if (mail && byMail)
    return (
      <DoorCard>
        <MailForm alone invite={invite} onSent={wait} />
        <p className="text-ui">
          <Button type="button" variant="link" size="inline" onClick={() => setByMail(false)}>
            Use another way
          </Button>
        </p>
      </DoorCard>
    )
  const refusal = why && (
    <p role="alert" className="text-destructive text-ui">
      {serviceRefusal(why, service)}
    </p>
  )
  const services = ways && <ServiceButtons names={ways.services} invite={invite} onBack={back} />
  const foot = (
    <>
      {demo && (
        <p className="text-muted-foreground text-center text-ui">
          Just looking?{' '}
          <Button asChild variant="link" size="inline">
            <a href="/demo">Try the demo</a>
          </Button>
        </p>
      )}
      {ways?.terms_url && ways.privacy_url && (
        <p className="text-muted-foreground text-center text-caption">
          By continuing you accept the{' '}
          <Button asChild variant="link" size="inline" className="text-caption">
            <a href={ways.terms_url} target="_blank" rel="noreferrer">
              Terms
            </a>
          </Button>{' '}
          and the{' '}
          <Button asChild variant="link" size="inline" className="text-caption">
            <a href={ways.privacy_url} target="_blank" rel="noreferrer">
              Privacy Policy
            </a>
          </Button>
          .
        </p>
      )}
    </>
  )
  if (ways && !ways.password)
    return (
      <DoorCard>
        {intro ?? (
          <h2 className="text-title font-medium">
            {ways.sign_up === 'open' ? 'Sign in or start an account' : 'Sign in'}
          </h2>
        )}
        {refusal}
        {ways.services.length > 0 && <div className="flex flex-col gap-2">{services}</div>}
        {mail && <MailForm invite={invite} onSent={wait} />}
        {!mail && ways.services.length === 0 && ways.url && (
          <p className="text-body">
            Signing in works at{' '}
            <Button asChild variant="link" size="inline" className="text-body">
              <a href={ways.url}>{ways.url}</a>
            </Button>
            .
          </p>
        )}
        {foot}
      </DoorCard>
    )
  const others = (mail || !!ways?.services.length) && (
    <div className="flex flex-col gap-3">
      {mail && (
        <Button type="button" variant="outline" onClick={() => setByMail(true)}>
          <Mail strokeWidth={1.75} />
          Get a code by e-mail
        </Button>
      )}
      {services}
    </div>
  )
  return (
    <DoorCard>
      {intro}
      {refusal}
      {/* On an invite the ways with nothing to fill in come first. */}
      {children && others}
      {children ?? (
        <form onSubmit={submit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sign-in-username">Username</Label>
            <Input
              id="sign-in-username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={64}
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sign-in-password">Password</Label>
            <Input
              id="sign-in-password"
              type="password"
              name="password"
              autoComplete="current-password"
              required
              maxLength={1024}
            />
          </div>
          <Button type="submit" disabled={login.isPending}>
            <LogIn strokeWidth={1.75} />
            Sign in
          </Button>
          {login.isError && <p className="text-destructive text-sm">{message(login.error)}</p>}
        </form>
      )}
      {!children && others}
      {!demo && !children && (
        <p className="text-center text-ui">
          <Button asChild variant="link" size="inline">
            <a href={FIRST_PASSWORD_GUIDE} target="_blank" rel="noreferrer">
              First time here?
            </a>
          </Button>
        </p>
      )}
      {foot}
    </DoorCard>
  )
}

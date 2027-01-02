import { useMutation, useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { daysLeft, listApiKeys } from '@/api/apiKeys'
import { changePassword, signOutEverywhere, type Me } from '@/api/auth'
import { getMySignIn } from '@/api/sign-in'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toastError } from '@/lib/toast'
import { useWays } from '@/lib/use-ways'
import { EmailRow, MY_SIGN_IN } from '@/settings/sections/EmailRow'
import { ServiceRow } from '@/settings/sections/ServiceRow'
import { Fold, Group, Item } from '@/settings/sections/Section'
import { openSettings, useSettingsSection } from '@/settings/store'

// A changed password keeps the person's API keys, so the toast says how many still work.
async function liveKeys() {
  return listApiKeys()
    .then(({ keys }) => keys.filter((key) => daysLeft(key) > 0).length)
    .catch(() => 0)
}

function PasswordForm({ username }: { username: string }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const change = useMutation({
    mutationFn: () => changePassword({ current, new: next }),
    onSuccess: async () => {
      setCurrent('')
      setNext('')
      const live = await liveKeys()
      toast.success(
        'Password changed',
        live > 0
          ? {
              description: `${live} API ${live === 1 ? 'key stays' : 'keys stay'} active.`,
              action: { label: 'Review keys', onClick: () => openSettings('api-keys') },
            }
          : undefined,
      )
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    change.mutate()
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {/* Lets password managers file the new password under the right account. */}
      <input type="text" value={username} autoComplete="username" readOnly hidden />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password-current">Current password</Label>
        <Input
          id="password-current"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
          maxLength={1024}
          required
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password-new">New password</Label>
        <Input
          id="password-new"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(event) => setNext(event.target.value)}
          minLength={10}
          maxLength={1024}
          required
        />
        <p className="text-muted-foreground text-ui">At least 10 characters.</p>
      </div>
      {change.isError && <p className="text-destructive text-ui">{change.error.message}</p>}
      <div>
        <Button type="submit" disabled={change.isPending}>
          Change password
        </Button>
      </div>
    </form>
  )
}

/** How the person signs in, a part of Profile. */
export function SignIn({ me }: { me: Me }) {
  // A link to the password, from the commands for one, comes to it opened.
  const [changing, setChanging] = useState(useSettingsSection() === 'security')
  const ways = useWays()
  const mine = useQuery({ queryKey: MY_SIGN_IN, queryFn: getMySignIn })
  const offered = ways?.services ?? []
  // Also those added before the server stopped offering them, or nobody could remove them.
  const services = [...new Set([...offered, ...(mine.data?.services ?? []).map((s) => s.name)])]
  // A reload drops every cached board and task along with the session.
  const everywhere = useMutation({
    mutationFn: signOutEverywhere,
    onSuccess: () => window.location.reload(),
    onError: toastError,
  })
  return (
    <Group title="Sign-in">
      {ways?.mail && <EmailRow />}
      {services.map((name) => (
        <ServiceRow key={name} name={name} offered={offered.includes(name)} />
      ))}
      {ways?.password !== false && mine.data?.has_password !== false && (
        <Fold
          title="Password"
          hint="A new one signs out your other devices."
          label="Change"
          open={changing}
          onOpen={setChanging}
        >
          <PasswordForm username={me.username} />
        </Fold>
      )}
      <Item
        title="Sessions"
        hint="A sign-in lasts 30 days in each browser. Signing out everywhere includes this one and ends your API keys."
      >
        <Button
          variant="outline"
          onClick={() => everywhere.mutate()}
          disabled={everywhere.isPending}
        >
          Sign out everywhere
        </Button>
      </Item>
    </Group>
  )
}

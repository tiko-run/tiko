import { handle } from '@/lib/username'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { updateMe, type Me } from '@/api/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useWays } from '@/lib/use-ways'
import { LeaveWorkspace } from '@/settings/sections/LeaveWorkspace'
import { WorkspaceUsage } from '@/settings/sections/WorkspaceUsage'
import { Item, Panel, SectionHeader } from '@/settings/sections/Section'
import { SignIn } from '@/settings/sections/Security'

export function Profile({ me }: { me: Me }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(me.name)
  const [username, setUsername] = useState(me.username)
  const save = useMutation({
    mutationFn: () => updateMe({ name: name.trim(), username: username.trim() }),
    // The rest of the answer, like the demo mark of the instance, stays as it was.
    onSuccess: (saved) => {
      queryClient.setQueryData(['auth'], (old: object | undefined) => ({
        ...old,
        signed_in: true,
        me: saved,
      }))
      toast.success('Profile saved')
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate()
  }
  // Nobody signs in with one they did not choose, nor where there are no passwords.
  const ways = useWays()
  const typed = ways?.password !== false && handle(me.username) !== ''
  const changed = name.trim() !== me.name || username.trim() !== me.username
  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title="Profile" />
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Panel>
          <Item title="Name" htmlFor="account-name" hint="How other people see you.">
            <Input
              id="account-name"
              className="bg-card w-64"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={64}
              required
            />
          </Item>
          {typed && (
            <Item
              title="Username"
              htmlFor="account-username"
              hint="You sign in with it. Letters, digits, dot, dash and underscore."
            >
              <Input
                id="account-username"
                className="bg-card w-64"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                minLength={3}
                maxLength={32}
                required
              />
            </Item>
          )}
        </Panel>
        {save.isError && <p className="text-destructive text-ui">{save.error.message}</p>}
        <Button type="submit" className="self-end" disabled={save.isPending || !changed}>
          Save profile
        </Button>
      </form>
      <SignIn me={me} />
      {/* An admin finds it in People and access, which a member does not have. */}
      {me.role === 'member' && me.workspace && <WorkspaceUsage />}
      <LeaveWorkspace me={me} />
    </div>
  )
}

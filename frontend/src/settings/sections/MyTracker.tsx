import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  getTracker,
  removeTrackerToken,
  saveTrackerToken,
  testJira,
  type Tracker,
} from '@/api/settings'
import { getCalDav } from '@/api/caldav'
import { choosePrefix, forgetPrefix, getPrefixChoices } from '@/api/tasks'
import type { Me } from '@/api/auth'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Segmented } from '@/components/ui/segmented'
import { toastError } from '@/lib/toast'
import { CalDavForm } from '@/settings/sections/CalDavForm'
import { Fold, Group, Item, Panel, SectionHeader } from '@/settings/sections/Section'
import { openSettings } from '@/settings/store'
import { didOnboarding } from '@/onboarding/done'
import { SourceMark } from '@/sources/SourceMark'
import { PREFIX_SOURCES, TOKEN_SOURCES, sourceLabel, sourceMark } from '@/sources/registry'

const ATLASSIAN_TOKENS = 'https://id.atlassian.com/manage-profile/security/api-tokens'

type TokenSourceForm = (typeof TOKEN_SOURCES)[number]

const SOURCE_HINT = {
  set: 'Your token is stored. Enter a new one to replace it.',
  unreadable: 'Your stored token no longer works here: the secret key changed. Enter it again.',
}

const HINT = {
  none: 'No token yet. Cards show only their keys until you connect one.',
  set: 'Your token is stored. Enter a new one to replace it.',
  unreadable:
    'Your stored token no longer works here: the Jira URL or the secret key changed. Enter it again.',
}

// Cards and searches go through the person's token, so open boards read again.
function useTokenChanged() {
  const queryClient = useQueryClient()
  return (next?: Tracker) => {
    if (next) {
      queryClient.setQueryData(['tracker'], next)
      didOnboarding('tracker')
    } else void queryClient.invalidateQueries({ queryKey: ['tracker'] })
    void queryClient.invalidateQueries({ queryKey: ['settings'] })
    void queryClient.invalidateQueries({ queryKey: ['board'] })
    void queryClient.invalidateQueries({ queryKey: ['refresh'] })
  }
}

function SourceTokenForm({ tracker, source }: { tracker: Tracker; source: TokenSourceForm }) {
  const [token, setToken] = useState('')
  const changed = useTokenChanged()
  const state = tracker.tokens[source.id] ?? 'none'
  const save = useMutation({
    mutationFn: () => saveTrackerToken(token.trim(), source.id),
    onSuccess: (next) => {
      setToken('')
      changed(next)
      toast.success(next.connected_as ? `Connected as ${next.connected_as}` : 'Token saved')
    },
  })
  const remove = useMutation({
    mutationFn: () => removeTrackerToken(source.id),
    onSuccess: () => {
      changed()
      toast.success('Token removed')
    },
    onError: toastError,
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate()
  }
  const field = `${source.id}-token`
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="text-muted-foreground text-ui">
        {source.intro}{' '}
        <a
          href={source.guide}
          target="_blank"
          rel="noreferrer"
          className="text-primary underline-offset-2 hover:underline"
        >
          {source.guideLabel}
        </a>
      </p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={field}>{source.label}</Label>
        <Input
          id={field}
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          autoComplete="off"
        />
        <p className="text-muted-foreground text-ui">
          {state === 'none' ? source.none : SOURCE_HINT[state]} It stays on the server and is never
          shown again.
        </p>
      </div>
      {save.isError && <p className="text-destructive text-ui">{save.error.message}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={save.isPending || !token.trim()}>
          Save {source.label}
        </Button>
        {state !== 'none' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Remove {source.label}
          </Button>
        )}
      </div>
    </form>
  )
}

function TokenForm({ tracker }: { tracker: Tracker }) {
  const cloud = tracker.kind === 'cloud'
  const jiraState = tracker.tokens.jira ?? 'none'
  const [token, setToken] = useState('')
  const [email, setEmail] = useState(tracker.email ?? '')
  const changed = useTokenChanged()
  const save = useMutation({
    mutationFn: () => saveTrackerToken(token.trim(), 'jira', cloud ? email.trim() : undefined),
    onSuccess: (next) => {
      setToken('')
      changed(next)
      toast.success('Token saved')
    },
  })
  const remove = useMutation({
    mutationFn: () => removeTrackerToken(),
    onSuccess: () => {
      changed()
      toast.success('Token removed')
    },
    onError: toastError,
  })
  const test = useMutation({
    mutationFn: () =>
      testJira({
        ...(token.trim() && { token: token.trim() }),
        ...(cloud && email.trim() && { email: email.trim() }),
      }),
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate()
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {cloud && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="tracker-email">Atlassian account e-mail</Label>
          <Input
            id="tracker-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="email"
            spellCheck={false}
          />
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tracker-token">{cloud ? 'API token' : 'Personal access token'}</Label>
        <Input
          id="tracker-token"
          type="password"
          value={token}
          onChange={(event) => setToken(event.target.value)}
          autoComplete="off"
        />
        <p className="text-muted-foreground text-ui">
          {HINT[jiraState]} It stays on the server and is never shown again.
          {cloud && (
            <>
              {' '}
              <a
                href={ATLASSIAN_TOKENS}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline-offset-2 hover:underline"
              >
                Create an API token
              </a>{' '}
              without scopes.
            </>
          )}
        </p>
      </div>
      {save.isError && <p className="text-destructive text-ui">{save.error.message}</p>}
      {test.isError && <p className="text-destructive text-ui">{test.error.message}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={save.isPending || !token.trim() || (cloud && !email.trim())}
        >
          Save token
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={test.isPending || (!token.trim() && jiraState !== 'set')}
          onClick={() => test.mutate()}
        >
          Test connection
        </Button>
        {jiraState !== 'none' && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            Remove token
          </Button>
        )}
        {test.isSuccess && (
          <span className="text-status-done-foreground text-ui">Connected as {test.data.user}</span>
        )}
      </div>
    </form>
  )
}

/** The remembered answers of the prefix dialog: where a bare key with each prefix goes. */
function KeyPrefixes({ provider }: { provider: string }) {
  // The instance's tracker, those that claim a bare key anywhere, and the stored choice.
  const options = (source: string) => [...new Set([provider, ...PREFIX_SOURCES, source])]
  const queryClient = useQueryClient()
  const choices = useQuery({ queryKey: ['key-prefixes'], queryFn: getPrefixChoices })
  const change = useMutation({
    mutationFn: ({ prefix, source }: { prefix: string; source: string | null }) =>
      source ? choosePrefix(prefix, source) : forgetPrefix(prefix).then(() => null),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['key-prefixes'] }),
    onError: toastError,
  })
  const list = choices.data?.choices ?? []
  if (list.length === 0) return null
  return (
    <Group
      title="When two trackers know a prefix"
      hint="A bare key like ENG-12 goes to the tracker that knows its prefix. When two of yours do, tiko asks once and keeps your answer here."
    >
      {list.map(({ prefix, source }) => (
        <Item key={prefix} title={<span className="font-mono">{prefix}</span>}>
          <Segmented
            aria-label={`Tracker for ${prefix}`}
            value={source}
            disabled={change.isPending}
            onValueChange={(option) => change.mutate({ prefix, source: option })}
            options={options(source).map((option) => ({
              value: option,
              label: sourceLabel(option),
              icon: <SourceMark source={option} />,
            }))}
          />
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Forget ${prefix}`}
            title="Ask again next time"
            disabled={change.isPending}
            onClick={() => change.mutate({ prefix, source: null })}
          >
            <X strokeWidth={1.75} />
          </Button>
        </Item>
      ))}
    </Group>
  )
}

/** The person's own access to every tracker: one row each, its form only when it is needed. */
export function MyTracker({ me }: { me: Me }) {
  const tracker = useQuery({ queryKey: ['tracker'], queryFn: getTracker })
  const caldav = useQuery({ queryKey: ['caldav'], queryFn: getCalDav })
  const data = tracker.data
  const admin = me.role === 'admin'
  // Jira without a token is what most people come here for: its form is open at once.
  // Decided once, so a saved token does not close the form it was typed in.
  const [open, setOpen] = useState<string | null>()
  if (open === undefined && data) {
    const wanted = data.provider === 'jira' && data.base_url && data.tokens.jira !== 'set'
    setOpen(wanted ? 'jira' : null)
  }
  const row = (id: string, set: boolean) => ({
    open: open === id,
    onOpen: (next: boolean) => setOpen(next ? id : null),
    label: set ? 'Manage' : 'Connect',
    mark: <SourceMark source={id} />,
    markAlone: sourceMark(id)?.markAlone,
  })
  const connected = (state: string | undefined) => (state === 'set' ? 'Connected' : undefined)
  return (
    <div className="flex flex-col gap-6">
      <SectionHeader
        title="Connections"
        description="Your own access to trackers. Cards show you only what it allows, and nobody else sees it."
      />
      {tracker.isPending && <p className="late text-muted-foreground text-ui">Loading…</p>}
      {tracker.isError && (
        <Alert variant="destructive">
          <AlertDescription>{tracker.error.message}</AlertDescription>
        </Alert>
      )}
      {data && (
        <Panel>
          {data.provider === 'demo' ? (
            <Item
              mark={<SourceMark source="jira" />}
              title="Jira"
              hint={
                admin
                  ? 'This tiko shows demo tasks, which need no token. Choose Jira in Tracker to see yours.'
                  : 'This tiko shows demo tasks, which need no token. To see Jira tasks, ask an admin to choose Jira in Tracker.'
              }
            >
              {admin && (
                <Button variant="outline" onClick={() => openSettings('task-source')}>
                  Open Tracker
                </Button>
              )}
            </Item>
          ) : (
            <Fold
              title="Jira"
              hint={data.base_url ?? 'An admin sets the Jira address in Tracker first.'}
              status={connected(data.tokens.jira)}
              {...row('jira', data.tokens.jira === 'set')}
            >
              {data.base_url ? (
                <TokenForm tracker={data} />
              ) : (
                <p className="text-muted-foreground text-ui">
                  An admin sets the Jira address in Tracker first.
                </p>
              )}
            </Fold>
          )}
          {TOKEN_SOURCES.map((source) => (
            <Fold
              key={source.id}
              title={source.name}
              hint={source.short}
              status={connected(data.tokens[source.id])}
              {...row(source.id, data.tokens[source.id] === 'set')}
            >
              <SourceTokenForm tracker={data} source={source} />
            </Fold>
          ))}
          <Fold
            title="CalDAV"
            hint="Task lists from Nextcloud, Radicale or another calendar server"
            status={caldav.data?.state === 'set' ? 'Connected' : undefined}
            {...row('caldav', caldav.data?.state === 'set')}
            mark={<CalendarCheck strokeWidth={1.75} />}
          >
            <CalDavForm />
          </Fold>
        </Panel>
      )}
      {data && <KeyPrefixes provider={data.provider} />}
    </div>
  )
}

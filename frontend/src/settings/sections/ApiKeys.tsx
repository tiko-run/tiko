import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Plus } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  createApiKey,
  daysLeft,
  listApiKeys,
  revokeApiKey,
  type ApiKey,
  type ApiKeyScope,
} from '@/api/apiKeys'
import { listBoards } from '@/api/boards'
import { ApiError } from '@/api/client'
import { getMySignIn } from '@/api/sign-in'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { copyLink } from '@/lib/copy'
import { shortDate } from '@/lib/time'
import { toastError } from '@/lib/toast'
import { ConfirmIdentity, needsConfirm } from '@/settings/sections/ConfirmIdentity'
import { MY_SIGN_IN } from '@/settings/sections/EmailRow'
import { PanelList, SectionHeader } from '@/settings/sections/Section'

const API_KEYS = ['api-keys']

const SCOPE_NAMES: Record<ApiKeyScope, string> = {
  read: 'Read',
  write: 'Read and write',
  full: 'Full access',
}
const EXPIRY_DAYS = [7, 30, 90, 365]

function expiry(key: ApiKey) {
  const days = daysLeft(key)
  if (days <= 0) return 'Expired'
  return `Expires in ${days} ${days === 1 ? 'day' : 'days'}`
}

function lastUsed(key: ApiKey) {
  if (!key.last_used_on) return 'Never used'
  // A plain day from the server, so it is not shifted by the time zone.
  const [year, month, date] = key.last_used_on.split('-').map(Number)
  return `Last used ${shortDate(new Date(year, month - 1, date).getTime())}`
}

/** A secret shown once, with a copy button. */
export function TokenBox({
  token,
  onDone,
  what = 'key',
}: {
  token: string
  onDone: () => void
  what?: 'key' | 'secret'
}) {
  const [copied, setCopied] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const copy = async () => {
    if (await copyLink(token, field.current, what)) setCopied(true)
  }
  return (
    <div className="bg-accent/60 flex flex-col gap-2 rounded-md border p-3">
      <p className="text-ui">Copy this {what} now. It is not shown again.</p>
      <div className="flex gap-2">
        <Input
          ref={field}
          readOnly
          value={token}
          aria-label={what === 'key' ? 'Key' : 'Secret'}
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

function Choice({ value, id, label }: { value: string; id: string; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <RadioGroupItem value={value} id={id} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  )
}

function CreateDialog({
  open,
  onOpenChange,
  onCreated,
  full,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (token: string) => void
  full: boolean
}) {
  const scopes: ApiKeyScope[] = full ? ['read', 'write', 'full'] : ['read', 'write']
  const queryClient = useQueryClient()
  const boards = useQuery({ queryKey: ['boards'], queryFn: listBoards, enabled: open })
  const [name, setName] = useState('')
  const [scope, setScope] = useState<ApiKeyScope>('read')
  const [reach, setReach] = useState<'all' | 'chosen'>('all')
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [days, setDays] = useState('90')
  const [password, setPassword] = useState('')
  const [wrongPassword, setWrongPassword] = useState<string | null>(null)
  // Someone who signs in without a password proves it is them by a recent sign-in instead.
  const mine = useQuery({ queryKey: MY_SIGN_IN, queryFn: getMySignIn, enabled: open })
  const hasPassword = mine.data?.has_password ?? true
  const create = useMutation({
    mutationFn: () =>
      createApiKey({
        name: name.trim(),
        scope,
        boards: reach === 'all' ? null : [...chosen],
        days: Number(days),
        password,
      }),
    onSuccess: (created) => {
      onCreated(created.token)
      onOpenChange(false)
      void queryClient.invalidateQueries({ queryKey: API_KEYS })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'invalid_credentials') {
        setWrongPassword(error.message)
      } else if (!needsConfirm(error)) toastError(error)
    },
  })
  const toggle = (id: string) =>
    setChosen((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const ready =
    name.trim() !== '' && (!hasPassword || password !== '') && (reach === 'all' || chosen.size > 0)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) create.mutate()
  }
  if (needsConfirm(create.error))
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New API key</DialogTitle>
            <DialogDescription>You signed in a while ago.</DialogDescription>
          </DialogHeader>
          <ConfirmIdentity
            email={mine.data?.email ?? null}
            hasPassword={hasPassword}
            onDone={() => create.mutate()}
          />
        </DialogContent>
      </Dialog>
    )
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>New API key</DialogTitle>
            <DialogDescription>
              The key reaches what you can see on its boards, and the Planning they use: people,
              teams and days away. What it reads leaves tiko through whatever uses it.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="api-key-name">Name</Label>
            <Input
              id="api-key-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="My agent"
              maxLength={60}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Access</span>
            <RadioGroup
              aria-label="Access"
              value={scope}
              onValueChange={(value) => setScope(value as ApiKeyScope)}
            >
              {scopes.map((item) => (
                <Choice
                  key={item}
                  value={item}
                  id={`api-key-scope-${item}`}
                  label={SCOPE_NAMES[item]}
                />
              ))}
            </RadioGroup>
            {scope === 'full' && (
              <p className="text-muted-foreground text-ui">
                Rewrites and removes anything on boards you can edit, as you could. tiko saves a
                copy of a board before the key changes people's work.
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Boards</span>
            <RadioGroup
              aria-label="Boards"
              value={reach}
              onValueChange={(value) => setReach(value as 'all' | 'chosen')}
            >
              <Choice value="all" id="api-key-boards-all" label="All my boards" />
              <Choice value="chosen" id="api-key-boards-chosen" label="Chosen boards" />
            </RadioGroup>
            {reach === 'chosen' && (
              <div className="max-h-48 overflow-y-auto rounded-md border p-1">
                {boards.isPending && (
                  <p className="text-muted-foreground p-1 text-ui">Loading boards…</p>
                )}
                {boards.isError && (
                  <p className="text-destructive p-1 text-ui">{boards.error.message}</p>
                )}
                {boards.isSuccess && boards.data.boards.length === 0 && (
                  <p className="text-muted-foreground p-1 text-ui">You have no boards yet.</p>
                )}
                <ul className="flex flex-col">
                  {boards.data?.boards.map((board) => (
                    <li key={board.id}>
                      <label className="hover:bg-accent flex w-full cursor-pointer items-center gap-2 rounded-sm px-1.5 py-1 text-ui">
                        <Checkbox
                          checked={chosen.has(board.id)}
                          onCheckedChange={() => toggle(board.id)}
                        />
                        <span className="min-w-0 flex-1 truncate">{board.name}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Expires in</span>
            <RadioGroup aria-label="Expires in" value={days} onValueChange={setDays}>
              {EXPIRY_DAYS.map((count) => (
                <Choice
                  key={count}
                  value={String(count)}
                  id={`api-key-days-${count}`}
                  label={`${count} days`}
                />
              ))}
            </RadioGroup>
          </div>
          {hasPassword && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="api-key-password">Current password</Label>
              <Input
                id="api-key-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value)
                  setWrongPassword(null)
                }}
                maxLength={1024}
                aria-invalid={wrongPassword !== null}
                required
              />
              {wrongPassword && <p className="text-destructive text-ui">{wrongPassword}</p>}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!ready || create.isPending}>
              Create key
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RevokeDialog({
  apiKey,
  onOpenChange,
}: {
  apiKey: ApiKey | null
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const revoke = useMutation({
    mutationFn: (id: string) => revokeApiKey(id),
    onSuccess: () => {
      toast.success(`${apiKey?.name} revoked`)
      onOpenChange(false)
    },
    onError: toastError,
    onSettled: () => queryClient.invalidateQueries({ queryKey: API_KEYS }),
  })
  return (
    <Dialog open={apiKey !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Revoke {apiKey?.name}?</DialogTitle>
          <DialogDescription>
            Scripts and agents that use this key stop working. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={revoke.isPending}
            onClick={() => apiKey && revoke.mutate(apiKey.id)}
          >
            Revoke
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function KeyRow({ apiKey, onRevoke }: { apiKey: ApiKey; onRevoke: (key: ApiKey) => void }) {
  const boards =
    apiKey.boards === null
      ? 'All boards'
      : `${apiKey.boards.length} ${apiKey.boards.length === 1 ? 'board' : 'boards'}`
  return (
    <li className="flex items-center gap-3">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{apiKey.name}</span>
        <span className="text-muted-foreground truncate text-caption">
          <span className="font-mono">tiko_{apiKey.prefix}…</span> · {boards} · Created{' '}
          {shortDate(Date.parse(apiKey.created_at))} · {expiry(apiKey)} · {lastUsed(apiKey)}
        </span>
      </div>
      <Badge variant="secondary">{SCOPE_NAMES[apiKey.scope]}</Badge>
      <Button variant="ghost" size="sm" className="-mr-2.5" onClick={() => onRevoke(apiKey)}>
        Revoke
      </Button>
    </li>
  )
}

export function ApiKeys() {
  const keys = useQuery({ queryKey: API_KEYS, queryFn: listApiKeys })
  const [creating, setCreating] = useState(false)
  const [token, setToken] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<ApiKey | null>(null)
  return (
    <div className="flex flex-col gap-6">
      <SectionHeader
        title="API keys"
        description="For your scripts and your own AI agent. A key sees the boards you see; what an agent reads leaves tiko through it."
        action={
          keys.data?.enabled && (
            <Button onClick={() => setCreating(true)}>
              <Plus strokeWidth={1.75} />
              New key
            </Button>
          )
        }
      />
      {token && <TokenBox token={token} onDone={() => setToken(null)} />}
      {keys.isPending && <p className="late text-muted-foreground text-ui">Loading…</p>}
      {keys.isError && (
        <Alert variant="destructive">
          <AlertDescription>{keys.error.message}</AlertDescription>
        </Alert>
      )}
      {keys.isSuccess && (
        <>
          {!keys.data.enabled && (
            <p className="text-muted-foreground text-ui">Your admin has switched API keys off.</p>
          )}
          {keys.data.keys.length === 0 && keys.data.enabled && (
            <p className="text-muted-foreground text-ui">No keys yet.</p>
          )}
          {keys.data.keys.length > 0 && (
            <PanelList>
              {keys.data.keys.map((item) => (
                <KeyRow key={item.id} apiKey={item} onRevoke={setRevoking} />
              ))}
            </PanelList>
          )}
        </>
      )}
      {creating && (
        <CreateDialog
          open
          onOpenChange={setCreating}
          onCreated={setToken}
          full={keys.data?.full ?? false}
        />
      )}
      <RevokeDialog apiKey={revoking} onOpenChange={(open) => !open && setRevoking(null)} />
    </div>
  )
}

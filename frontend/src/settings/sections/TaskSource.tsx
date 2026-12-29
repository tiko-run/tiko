import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  getJiraDateFields,
  getJiraLinkTypes,
  getSettings,
  saveSettings,
  type Settings,
} from '@/api/settings'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Segmented } from '@/components/ui/segmented'
import { Group, Item, Panel, SectionHeader } from '@/settings/sections/Section'
import { TypeIcons } from '@/settings/sections/TypeIcons'
import { openSettings } from '@/settings/store'

function ServerNote({ name }: { name: string }) {
  return (
    <>
      Set by the server with <code className="font-mono">{name}</code>.
    </>
  )
}

// Radix radio items need a non-empty value; the API takes an empty one for Auto.
const AUTO = 'auto'

/** The Jira field a task's start is read from: Auto, or one of the site's date fields. */
function StartField({
  site,
  value,
  onChange,
}: {
  site: string
  value: string
  onChange: (id: string) => void
}) {
  // Kept per site, so fields of a site left a moment ago are never offered for the new one.
  const fields = useQuery({ queryKey: ['jira-date-fields', site], queryFn: getJiraDateFields })
  const chosen = fields.data?.find((field) => field.id === value)
  return (
    <Item
      id="start-field-label"
      title="Start date field"
      hint={
        <>
          Auto takes the first filled Start date or Target start.
          {fields.isError && ' Connect your own token in Connections to pick another field.'}
        </>
      }
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            className="max-w-64"
            aria-labelledby="start-field-label start-field-value"
          >
            <span id="start-field-value">{value ? (chosen?.name ?? value) : 'Auto'}</span>
            <ChevronDown strokeWidth={1.75} />
          </Button>
        </DropdownMenuTrigger>
        {/* A site may list dozens of date fields with long names: a fixed width, one line each,
            and a scroll within the screen. */}
        <DropdownMenuContent
          align="start"
          collisionPadding={8}
          className="max-h-[min(var(--radix-dropdown-menu-content-available-height),22rem)] w-80 overflow-y-auto"
        >
          <DropdownMenuRadioGroup
            value={value || AUTO}
            onValueChange={(id) => onChange(id === AUTO ? '' : id)}
          >
            <DropdownMenuRadioItem value={AUTO}>Auto</DropdownMenuRadioItem>
            {fields.data?.map((field) => (
              <DropdownMenuRadioItem key={field.id} value={field.id} title={field.name}>
                <span className="min-w-0 flex-1 truncate">{field.name}</span>
                <span className="text-muted-foreground shrink-0 pl-3 font-mono text-label">
                  {field.id}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </Item>
  )
}

/** Jira link directions whose tasks come as children when a task is added to a Gantt. */
function ChildLinks({
  site,
  value,
  onChange,
}: {
  site: string
  value: string[]
  onChange: (ids: string[]) => void
}) {
  const types = useQuery({ queryKey: ['jira-link-types', site], queryFn: getJiraLinkTypes })
  const names = new Map(types.data?.map((type) => [type.id, type.name]))
  const shown = value.map((id) => names.get(id) ?? id).join(', ')
  return (
    <Item
      id="child-links-label"
      title="Links that count as children"
      hint={
        <>
          A task linked this way comes under its task on a Gantt.
          {types.isError && ' Connect your own token in Connections to pick link types.'}
        </>
      }
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            className="max-w-64"
            aria-labelledby="child-links-label child-links-value"
          >
            <span id="child-links-value" className="truncate">
              {shown || 'None'}
            </span>
            <ChevronDown strokeWidth={1.75} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          collisionPadding={8}
          className="max-h-[min(var(--radix-dropdown-menu-content-available-height),22rem)] w-80 overflow-y-auto"
        >
          {[
            ...(types.data ?? []),
            // A saved type Jira no longer lists stays here by its id, so it can be removed.
            ...(types.data
              ? value.filter((id) => !names.has(id)).map((id) => ({ id, name: id }))
              : []),
          ].map((type) => {
            const on = value.includes(type.id)
            return (
              <DropdownMenuCheckboxItem
                key={type.id}
                checked={on}
                disabled={!on && value.length >= 10}
                title={type.name}
                onSelect={(event) => event.preventDefault()}
                onCheckedChange={() =>
                  onChange(on ? value.filter((id) => id !== type.id) : [...value, type.id])
                }
              >
                <span className="min-w-0 flex-1 truncate">{type.name}</span>
              </DropdownMenuCheckboxItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </Item>
  )
}

// The usual steps, and the stored one when it is none of them.
const INTERVALS = [30, 60, 120, 300]

function TaskSourceForm({ settings }: { settings: Settings }) {
  const providerLocked = settings.locked.includes('provider')
  const urlLocked = settings.locked.includes('jira_base_url')
  const queryClient = useQueryClient()
  const [provider, setProvider] = useState(settings.provider)
  const [baseUrl, setBaseUrl] = useState(settings.jira.base_url ?? '')
  const [intervalS, setIntervalS] = useState(String(settings.refresh_interval_s))
  const [startField, setStartField] = useState(settings.jira.start_field ?? '')
  const [childLinks, setChildLinks] = useState(settings.jira.child_links)
  // A field belongs to the site it was read from: shown for the saved URL only.
  const sameSite =
    provider === 'jira' && !!settings.jira.base_url && baseUrl.trim() === settings.jira.base_url

  const intervals = [...new Set([...INTERVALS, settings.refresh_interval_s])].sort((a, b) => a - b)

  const save = useMutation({
    mutationFn: () =>
      saveSettings({
        provider,
        refresh_interval_s: Number(intervalS),
        ...(baseUrl.trim() && { jira: { base_url: baseUrl.trim() } }),
        ...(sameSite && { jira_start_field: startField, jira_child_links: childLinks }),
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(['settings'], saved)
      // A new site clears the choice on the server; the form follows, so a later save keeps it.
      setStartField(saved.jira.start_field ?? '')
      setChildLinks(saved.jira.child_links)
      // Cards resolve through the selected provider, so re-read open boards.
      void queryClient.invalidateQueries({ queryKey: ['board'] })
      void queryClient.invalidateQueries({ queryKey: ['refresh'] })
      void queryClient.invalidateQueries({ queryKey: ['tracker'] })
      toast.success('Settings saved')
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      <Panel>
        <Item
          id="provider-label"
          title="Source"
          hint={
            providerLocked ? (
              <ServerNote name="TIKO_TRACKER" />
            ) : (
              'Demo tasks are DEMO-1 to DEMO-12. Jira is Cloud, Data Center or Server.'
            )
          }
        >
          <Segmented
            aria-labelledby="provider-label"
            value={provider}
            onValueChange={(value) => setProvider(value as Settings['provider'])}
            disabled={providerLocked}
            options={[
              { value: 'demo', label: 'Demo tasks' },
              { value: 'jira', label: 'Jira' },
            ]}
          />
        </Item>
        {provider === 'jira' && (
          <Item
            title="Jira address"
            htmlFor="jira-url"
            hint={
              urlLocked ? (
                <ServerNote name="JIRA_BASE_URL" />
              ) : settings.jira.kind && baseUrl.trim() === settings.jira.base_url ? (
                `${settings.jira.kind === 'cloud' ? 'Jira Cloud' : 'Jira Data Center or Server'}, as the site reports.`
              ) : (
                'Another address asks everyone to enter their token again.'
              )
            }
          >
            <Input
              id="jira-url"
              type="url"
              className="bg-card w-72"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://jira.example.com"
              autoComplete="off"
              spellCheck={false}
              readOnly={urlLocked}
              disabled={urlLocked}
            />
          </Item>
        )}
        <Item
          id="refresh-label"
          title="Refresh every"
          hint="One request to Jira per open board each time."
        >
          <Segmented
            aria-labelledby="refresh-label"
            value={intervalS}
            onValueChange={setIntervalS}
            options={intervals.map((seconds) => ({
              value: String(seconds),
              label: seconds % 60 ? `${seconds} s` : `${seconds / 60} min`,
            }))}
          />
        </Item>
      </Panel>
      {!settings.secret_key_configured && (
        <Alert>
          <AlertDescription>
            Set TIKO_SECRET_KEY in .env and restart tiko so people can store their tokens.
          </AlertDescription>
        </Alert>
      )}
      {sameSite && (
        <Group title="How tasks are read">
          <StartField
            site={settings.jira.base_url ?? ''}
            value={startField}
            onChange={setStartField}
          />
          <ChildLinks
            site={settings.jira.base_url ?? ''}
            value={childLinks}
            onChange={setChildLinks}
          />
        </Group>
      )}
      {provider === 'jira' && (
        <p className="text-muted-foreground text-ui">
          Each person connects their own token in{' '}
          <Button
            variant="link"
            size="inline"
            type="button"
            onClick={() => openSettings('tracker')}
          >
            Connections
          </Button>
          , so cards show what their own Jira access allows.
        </p>
      )}

      {save.isError && (
        <Alert variant="destructive">
          <AlertDescription>{save.error.message}</AlertDescription>
        </Alert>
      )}
      <Button type="submit" className="self-end" disabled={save.isPending}>
        Save settings
      </Button>
    </form>
  )
}

export function TaskSource() {
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  return (
    <div className="flex flex-col gap-6">
      <SectionHeader
        title="Tracker"
        description="Where cards get their tasks, for everyone on this tiko."
      />
      {settings.isPending && <p className="late text-muted-foreground text-ui">Loading…</p>}
      {settings.isError && (
        <Alert variant="destructive">
          <AlertDescription>{settings.error.message}</AlertDescription>
        </Alert>
      )}
      {settings.isSuccess && <TaskSourceForm settings={settings.data} />}
      {settings.isSuccess && <TypeIcons settings={settings.data} />}
    </div>
  )
}

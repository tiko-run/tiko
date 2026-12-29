import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Archive, ArchiveRestore, CalendarRange, Plus, X } from 'lucide-react'
import { useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import type { Me } from '@/api/auth'
import {
  addField,
  addPerson,
  addStageType,
  addTimeOff,
  changeField,
  changePerson,
  changeStageType,
  dropView,
  freeHue,
  HUES,
  parseTeams,
  PLANNING_KEY,
  removeTimeOff,
  removeView,
  setDaysOff,
  setPlanning,
  storeField,
  storePerson,
  storeStageType,
  usePlanningQuery,
  type Field,
  type Hue,
  type Planning as PlanningData,
  type Person,
  type SavedView,
  type StageType,
} from '@/api/planning'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { formatDate, parseDay } from '@/modules/gantt/timeline'
import { offDates } from '@/modules/gantt/timeoff'
import { cn } from '@/lib/utils'
import { splitOptions } from '@/modules/gantt/fields'
import { toastError } from '@/lib/toast'
import { ImportPeople } from '@/settings/sections/ImportPeople'
import { stageColors } from '@/planning/colors'
import { Item, Panel, PanelList, SectionHeader } from '@/settings/sections/Section'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Workload } from '@/settings/sections/Workload'

export function Planning({ me }: { me: Me }) {
  const queryClient = useQueryClient()
  const planning = usePlanningQuery()
  const admin = me.role === 'admin'
  const toggle = useMutation({
    mutationFn: setPlanning,
    onSuccess: (saved) => queryClient.setQueryData(PLANNING_KEY, saved),
    onError: toastError,
  })
  const enabled = planning.data?.enabled ?? false
  const data = enabled ? planning.data : undefined
  return (
    <div className="flex flex-col gap-6">
      <SectionHeader title="Planning" description="For the Gantt on every board of this tiko." />
      <Panel>
        <Item
          title="Cut Gantt rows into stages"
          htmlFor="planning-mode"
          hint={
            admin
              ? 'Off, every task is one bar. The stages are kept until it is on again.'
              : 'Only an admin can switch Planning on or off.'
          }
        >
          <Switch
            id="planning-mode"
            checked={enabled}
            disabled={!planning.data || !admin || toggle.isPending}
            onCheckedChange={(on) => toggle.mutate(on)}
          />
        </Item>
      </Panel>
      {data && (
        <Tabs defaultValue="stages" className="flex flex-col gap-4">
          <TabsList aria-label="Planning">
            <TabsTrigger value="stages">Stages</TabsTrigger>
            <TabsTrigger value="people">People</TabsTrigger>
            <TabsTrigger value="fields">Fields</TabsTrigger>
            <TabsTrigger value="views">Views</TabsTrigger>
            <TabsTrigger value="off">Days off</TabsTrigger>
          </TabsList>
          <TabsContent value="stages">
            <StageTypes types={data.types} />
          </TabsContent>
          <TabsContent value="people">
            <People people={data.people} types={data.types} admin={admin} />
          </TabsContent>
          <TabsContent value="fields">
            <Fields fields={data.fields} />
          </TabsContent>
          <TabsContent value="views">
            <Views views={data.views} />
          </TabsContent>
          <TabsContent value="off">
            <DaysOff dates={data.daysOff} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}

// A field that looks like text until it is pointed at or typed in.
const QUIET =
  'hover:border-input focus-visible:bg-card h-8 flex-1 border-transparent bg-transparent dark:bg-transparent'

function Listing({
  hint,
  action,
  children,
}: {
  hint: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <p className="text-muted-foreground max-w-[62ch] text-ui">{hint}</p>
        {action}
      </div>
      {children}
    </div>
  )
}

/** The color of a stage type: a dot that opens the hues. */
function StageColor({ type, onPick }: { type: StageType; onPick: (hue: Hue) => void }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="icon" variant="ghost" aria-label={`Color of ${type.name}`} title="Color">
          <span className="size-4 rounded-full" style={dot(type.hue)} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-auto flex-row gap-1.5 p-2">
        {HUES.map((hue) => (
          <button
            key={hue}
            type="button"
            aria-label={`Hue ${hue}`}
            aria-pressed={type.hue === hue}
            onClick={() => onPick(hue)}
            className={cn(
              'size-5 rounded-full outline-offset-2',
              type.hue === hue && 'outline-primary outline-1',
            )}
            style={dot(hue)}
          />
        ))}
      </PopoverContent>
    </Popover>
  )
}

function dot(hue: number) {
  const { background, boxShadow } = stageColors(hue)
  return { background, boxShadow }
}

function StageTypes({ types }: { types: StageType[] }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const replace = (saved: StageType) => storeStageType(queryClient, saved)
  const change = useMutation({
    mutationFn: ({ id, ...rest }: { id: string; name?: string; hue?: Hue; archived?: boolean }) =>
      changeStageType(id, rest),
    onSuccess: replace,
    onError: toastError,
  })
  const add = useMutation({
    mutationFn: addStageType,
    onSuccess: (saved) => {
      replace(saved)
      setName('')
    },
    onError: toastError,
  })
  const active = types.filter((t) => !t.archived)
  const archived = types.filter((t) => t.archived)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim()) add.mutate({ name: name.trim(), hue: freeHue(types) })
  }
  return (
    <Listing hint="A stage takes its name and color on every Gantt. Archived, it stays where it is used.">
      <PanelList>
        {active.map((t) => (
          <li key={t.id} className="flex items-center gap-2">
            <StageColor type={t} onPick={(hue) => change.mutate({ id: t.id, hue })} />
            <Draft
              label={`Name of ${t.name}`}
              value={t.name}
              maxLength={40}
              required
              onSave={(next) => change.mutate({ id: t.id, name: next })}
              className="font-medium"
            />
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Archive ${t.name}`}
              title="Archive: stages keep it, new stages cannot pick it"
              onClick={() => change.mutate({ id: t.id, archived: true })}
            >
              <Archive className="size-4" />
            </Button>
          </li>
        ))}
        <li>
          <form onSubmit={submit} className="-ml-2.5 flex gap-2">
            <Input
              aria-label="New stage type"
              placeholder="Add a stage, e.g. Testing"
              maxLength={40}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={QUIET}
            />
            <Button type="submit" variant="ghost" disabled={!name.trim() || add.isPending}>
              Add
            </Button>
          </form>
        </li>
      </PanelList>
      {archived.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-caption">Archived</span>
          {archived.map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t.name}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => change.mutate({ id: t.id, archived: false })}
              >
                <ArchiveRestore className="size-4" />
                Restore
              </Button>
            </div>
          ))}
        </div>
      )}
    </Listing>
  )
}

const SOURCES: Record<Person['source'], string> = {
  manual: 'Added by hand',
  tracker: 'Tracker assignee',
}

function People({
  people,
  types,
  admin,
}: {
  people: Person[]
  types: StageType[]
  admin: boolean
}) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [teams, setTeams] = useState('')
  const replace = (saved: Person) => storePerson(queryClient, saved)
  const change = useMutation({
    mutationFn: ({
      id,
      ...rest
    }: {
      id: string
      name?: string
      teams?: string[]
      archived?: boolean
    }) => changePerson(id, rest),
    onSuccess: replace,
    onError: toastError,
  })
  const add = useMutation({
    mutationFn: addPerson,
    onSuccess: (saved) => {
      replace(saved)
      setName('')
      setTeams('')
    },
    onError: toastError,
  })
  const active = people.filter((p) => !p.archived)
  const archived = people.filter((p) => p.archived)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim()) add.mutate({ name: name.trim(), teams: parseTeams(teams) })
  }
  return (
    <Listing
      hint="Who stages are planned for. Most of them never sign in: accounts are a list of their own."
      action={<ImportPeople admin={admin} />}
    >
      <PanelList>
        {active.map((p) => (
          <li key={p.id} className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              {p.from_hook ? (
                // The webhook owns name and teams: they change where it sends them from.
                <div
                  className="flex min-w-0 flex-1 items-center gap-2 px-2.5"
                  title={`Change the name and teams where the webhook ${p.from_hook} sends them from`}
                >
                  <span className="truncate font-medium">{p.name}</span>
                  <span className="text-muted-foreground truncate text-ui">
                    {p.teams.join(', ')}
                  </span>
                </div>
              ) : (
                <>
                  <Draft
                    label={`Name of ${p.name}`}
                    value={p.name}
                    maxLength={80}
                    required
                    onSave={(next) => change.mutate({ id: p.id, name: next })}
                    className="font-medium"
                  />
                  <Draft
                    label={`Teams of ${p.name}`}
                    placeholder="Teams"
                    value={p.teams.join(', ')}
                    onSave={(next) => change.mutate({ id: p.id, teams: parseTeams(next) })}
                  />
                </>
              )}
              <span className="text-muted-foreground w-24 shrink-0 truncate text-caption">
                {p.from_hook ? `From ${p.from_hook}` : SOURCES[p.source]}
              </span>
              <Button
                size="icon"
                variant={open === p.id ? 'secondary' : 'ghost'}
                aria-label={`Workload of ${p.name}`}
                aria-expanded={open === p.id}
                title="Stages on every board over the next twelve weeks"
                onClick={() => setOpen(open === p.id ? null : p.id)}
              >
                <CalendarRange className="size-4" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Archive ${p.name}`}
                title="Archive: stages keep the name, nobody offers it again"
                onClick={() => change.mutate({ id: p.id, archived: true })}
              >
                <Archive className="size-4" />
              </Button>
            </div>
            <TimeOffList person={p} />
            {open === p.id && <Workload person={p} types={types} />}
          </li>
        ))}
        <li>
          <form onSubmit={submit} className="-ml-2.5 flex gap-2">
            <Input
              aria-label="New person"
              placeholder="Add a person"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={QUIET}
            />
            <Input
              aria-label="Teams of the new person"
              placeholder="Teams, e.g. Web, Core"
              value={teams}
              onChange={(event) => setTeams(event.target.value)}
              className={QUIET}
            />
            <Button type="submit" variant="ghost" disabled={!name.trim() || add.isPending}>
              Add
            </Button>
          </form>
        </li>
      </PanelList>
      {archived.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-caption">Archived</span>
          {archived.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{p.name}</span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Restore ${p.name}`}
                onClick={() => change.mutate({ id: p.id, archived: false })}
              >
                <ArchiveRestore className="size-4" />
                Restore
              </Button>
            </div>
          ))}
        </div>
      )}
    </Listing>
  )
}

function Fields({ fields }: { fields: Field[] }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const replace = (saved: Field) => storeField(queryClient, saved)
  // The last change sent per field: an older answer arriving late must not undo a newer one.
  const sent = useRef(new Map<string, number>())
  const change = useMutation({
    mutationFn: async ({
      id,
      ...rest
    }: {
      id: string
      name?: string
      archived?: boolean
      options?: string[]
    }) => {
      const turn = (sent.current.get(id) ?? 0) + 1
      sent.current.set(id, turn)
      return { turn, saved: await changeField(id, rest) }
    },
    onSuccess: ({ turn, saved }) => {
      if (sent.current.get(saved.id) === turn) replace(saved)
    },
    onError: toastError,
  })
  const add = useMutation({
    mutationFn: (name: string) => addField(name),
    onSuccess: (saved) => {
      replace(saved)
      setName('')
    },
    onError: toastError,
  })
  const active = fields.filter((f) => !f.archived)
  const archived = fields.filter((f) => f.archived)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim()) add.mutate(name.trim())
  }
  return (
    <Listing hint="Columns a Gantt can show beside the titles. A child row shows its parent's value until it gets its own.">
      <PanelList>
        {active.map((f) => (
          <li key={f.id} className="flex items-center gap-2">
            <Draft
              label={`Name of field ${f.name}`}
              value={f.name}
              maxLength={40}
              required
              onSave={(next) => change.mutate({ id: f.id, name: next })}
            />
            {f.type === 'list' ? (
              <Draft
                label={`Options of field ${f.name}`}
                value={f.options.join(', ')}
                required
                onSave={(next) => {
                  const options = splitOptions(next)
                  if (options.length) change.mutate({ id: f.id, options })
                }}
              />
            ) : (
              f.type === 'number' && (
                <span className="text-muted-foreground shrink-0 px-1 text-caption">Number</span>
              )
            )}
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Archive field ${f.name}`}
              title="Archive: rows keep their values, the column is offered no more"
              onClick={() => change.mutate({ id: f.id, archived: true })}
            >
              <Archive className="size-4" />
            </Button>
          </li>
        ))}
        <li>
          <form onSubmit={submit} className="-ml-2.5 flex gap-2">
            <Input
              aria-label="New field"
              placeholder="Add a field, e.g. Quarter"
              maxLength={40}
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={QUIET}
            />
            <Button type="submit" variant="ghost" disabled={!name.trim() || add.isPending}>
              Add
            </Button>
          </form>
        </li>
      </PanelList>
      {archived.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-muted-foreground text-caption">Archived</span>
          {archived.map((f) => (
            <div key={f.id} className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{f.name}</span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Restore field ${f.name}`}
                onClick={() => change.mutate({ id: f.id, archived: false })}
              >
                <ArchiveRestore className="size-4" />
                Restore
              </Button>
            </div>
          ))}
        </div>
      )}
    </Listing>
  )
}

function Views({ views }: { views: SavedView[] }) {
  const queryClient = useQueryClient()
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await removeView(id)
      return id
    },
    onSuccess: (id) => dropView(queryClient, id),
    onError: toastError,
  })
  return (
    <Listing
      hint={
        views.length
          ? 'Saved sets of Gantt filters. Every Gantt lists them above its rows.'
          : 'No views yet. Filter a Gantt and pick "Save as view".'
      }
    >
      {views.length > 0 && (
        <PanelList>
          {views.map((view) => (
            <li key={view.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-ui font-medium">{view.name}</span>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Delete view ${view.name}`}
                disabled={remove.isPending}
                onClick={() => remove.mutate(view.id)}
              >
                <X className="size-4" />
              </Button>
            </li>
          ))}
        </PanelList>
      )}
    </Listing>
  )
}

/** Holidays and other days nobody works: shaded and not counted on working-day Gantts. */
function DaysOff({ dates }: { dates: string[] }) {
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState('')
  const save = useMutation({
    mutationFn: (next: string[]) => setDaysOff(next),
    onSuccess: (saved) => {
      queryClient.setQueryData<PlanningData>(
        PLANNING_KEY,
        (was) => was && { ...was, daysOff: saved.dates },
      )
      void queryClient.invalidateQueries({ queryKey: ['workload'] })
      setDraft('')
    },
    onError: toastError,
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (draft && !dates.includes(draft)) save.mutate([...dates, draft])
  }
  return (
    <Listing
      hint={
        'Holidays for everyone. A Gantt with "Working days only" shades them and leaves them out of every count.'
      }
    >
      <Panel>
        <div
          className="flex flex-wrap items-center gap-1 text-caption"
          role="group"
          aria-label="Days off"
        >
          {dates.map((iso) => (
            <span
              key={iso}
              className="bg-muted flex items-center gap-0.5 rounded-full py-0.5 pr-0.5 pl-2 tabular-nums"
            >
              {formatDate(parseDay(iso), true)}
              <button
                type="button"
                aria-label={`Remove day off ${iso}`}
                disabled={save.isPending}
                onClick={() => save.mutate(dates.filter((d) => d !== iso))}
                className="text-muted-foreground hover:text-foreground rounded-full p-0.5"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          {dates.length === 0 && <span className="text-muted-foreground mr-1">None</span>}
          <form onSubmit={submit} className="flex items-center gap-1">
            <Input
              type="date"
              aria-label="New day off"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              className="h-7 w-36 text-caption"
            />
            <Button type="submit" size="xs" variant="outline" disabled={!draft || save.isPending}>
              Add
            </Button>
          </form>
        </div>
      </Panel>
    </Listing>
  )
}

/** A person's time off as chips to remove, and a form for a new range. Dates only. */
function TimeOffList({ person }: { person: Person }) {
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [span, setSpan] = useState({ start: '', end: '' })
  const replace = (saved: Person) => {
    storePerson(queryClient, saved)
    // An open workload card reads time off from the server.
    void queryClient.invalidateQueries({ queryKey: ['workload', saved.id] })
  }
  const add = useMutation({
    mutationFn: () => addTimeOff(person.id, span),
    onSuccess: (saved) => {
      replace(saved)
      setAdding(false)
      setSpan({ start: '', end: '' })
    },
    onError: toastError,
  })
  const remove = useMutation({
    mutationFn: (offId: string) => removeTimeOff(person.id, offId),
    onSuccess: replace,
    onError: toastError,
  })
  const valid = Boolean(span.start && span.end) && span.end >= span.start
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (valid) add.mutate()
  }
  return (
    <div className="flex flex-wrap items-center gap-1 text-caption">
      <span className="text-muted-foreground mr-1">Time off</span>
      {person.off.map((off) => (
        <span
          key={off.id}
          className="bg-muted flex items-center gap-0.5 rounded-full py-0.5 pr-0.5 pl-2 tabular-nums"
        >
          {offDates(off)}
          <button
            type="button"
            aria-label={`Remove time off ${offDates(off)} of ${person.name}`}
            disabled={remove.isPending}
            onClick={() => remove.mutate(off.id)}
            className="text-muted-foreground hover:text-foreground rounded-full p-0.5"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      {person.off.length === 0 && !adding && <span className="text-muted-foreground">None</span>}
      {adding ? (
        <form onSubmit={submit} className="flex items-center gap-1">
          <Input
            type="date"
            aria-label={`${person.name} is away from`}
            value={span.start}
            onChange={(event) => setSpan({ ...span, start: event.target.value })}
            className="h-7 w-36 text-caption"
          />
          <span className="text-muted-foreground">–</span>
          <Input
            type="date"
            aria-label={`${person.name} is away until`}
            value={span.end}
            min={span.start || undefined}
            onChange={(event) => setSpan({ ...span, end: event.target.value })}
            className="h-7 w-36 text-caption"
          />
          <Button type="submit" size="xs" variant="outline" disabled={!valid || add.isPending}>
            Add
          </Button>
          <Button type="button" size="xs" variant="ghost" onClick={() => setAdding(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <Button
          size="xs"
          variant="ghost"
          aria-label={`Add time off for ${person.name}`}
          onClick={() => setAdding(true)}
        >
          <Plus className="size-3" />
          Time off
        </Button>
      )}
    </div>
  )
}

/** Saved on blur or Enter; shows the live value until focused, so a change by someone else lands. */
function Draft({
  label,
  value,
  onSave,
  required = false,
  className,
  ...rest
}: {
  label: string
  value: string
  onSave: (next: string) => void
  required?: boolean
  className?: string
  style?: CSSProperties
  placeholder?: string
  maxLength?: number
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const save = () => {
    const next = (draft ?? value).trim()
    setDraft(null)
    if (next !== value && (next || !required)) onSave(next)
  }
  return (
    <Input
      aria-label={label}
      value={draft ?? value}
      onFocus={() => setDraft(value)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      className={cn(QUIET, className)}
      {...rest}
    />
  )
}

import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRightFromLine,
  ArrowRightToLine,
  SignalHigh,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { toast } from 'sonner'
import { getAuthStatus } from '@/api/auth'
import { findColleagues } from '@/api/boards'
import { ApiError } from '@/api/client'
import { getTaskDetails, type Task, type TaskChange, type TaskDetails } from '@/api/tasks'
import { useToday } from '@/calendar/useToday'
import { writeTask } from '@/canvas/changed-tasks'
import { STATUS_DOT } from '@/canvas/nodes/TaskBits'
import { errorMessage } from '@/canvas/refs'
import { taskRef } from '@/canvas/tasks-context'
import { DateInput } from '@/components/DateInput'
import { DayGrid } from '@/components/DayGrid'
import { showDate } from '@/components/days'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { formatDate, formatDay, parseDay } from '@/modules/gantt/timeline'
import { shortKey } from '@/sources/registry'
import { SourceMark } from '@/sources/SourceMark'

const STATUSES = [
  { value: 'todo', name: 'To do', category: 'new' },
  { value: 'doing', name: 'In progress', category: 'indeterminate' },
  { value: 'done', name: 'Done', category: 'done' },
] as const
const PRIORITIES = [
  { value: 'high', name: 'High' },
  { value: 'medium', name: 'Medium' },
  { value: 'low', name: 'Low' },
] as const
const MAX_TITLE = 500
const MAX_DESCRIPTION = 20_000
// A search field over a handful of names would be in the way.
const FEW = 8

/** The task as it will read once the change is stored. */
function shownWith(task: Task, change: TaskChange, assignee?: string | null): Task {
  const status = STATUSES.find(({ value }) => value === change.status)
  const priority = PRIORITIES.find(({ value }) => value === change.priority)
  return {
    ...task,
    ...(change.title !== undefined && { summary: change.title }),
    ...(status && { status_name: status.name, status_category: status.category }),
    ...(change.priority !== undefined && { priority_name: priority?.name ?? null }),
    ...(change.start !== undefined && { start: change.start }),
    ...(change.due !== undefined && { due: change.due }),
    ...(change.assignee_id !== undefined && { assignee_name: assignee ?? null }),
  }
}

/** The mini-card of a task tiko may change: every field is changed in its place, at once. */
export function TaskEditor({ task: given, planned }: { task: Task; planned?: string }) {
  const client = useQueryClient()
  const ref = taskRef(given)
  const details = useQuery({
    queryKey: ['task-details', ref],
    queryFn: () => getTaskDetails(given),
    staleTime: 0,
  })
  // What was sent and not answered yet, drawn over the stored task.
  const [sent, setSent] = useState<{ change: TaskChange; assignee?: string | null }[]>([])
  const read = details.data?.task
  // The board may have heard of a change since the card was opened.
  const stored = read && read.fetched_at >= given.fetched_at ? read : given
  const task = sent.reduce((t, s) => shownWith(t, s.change, s.assignee), stored)
  const handed = sent.findLast(({ change }) => change.assignee_id !== undefined)
  const assigneeId = handed ? handed.change.assignee_id : details.data?.assignee_id

  const change = async (next: TaskChange, assignee?: string | null) => {
    const item = { change: next, assignee }
    setSent((all) => [...all, item])
    try {
      await writeTask(client, given, next)
    } catch (error) {
      toast.error('Not changed', { description: errorMessage(error) })
    } finally {
      setSent((all) => all.filter((other) => other !== item))
    }
  }

  return (
    <div className="flex flex-col text-ui leading-5">
      <div className="text-muted-foreground flex h-6 items-center gap-1.5">
        <SourceMark source={task.source} />
        <span className="text-primary font-mono text-xs tabular-nums">
          {shortKey(task.source, task.key, task)}
        </span>
      </div>
      <TitleField value={task.summary} onSave={(title) => void change({ title })} />
      <div className="mt-1 grid grid-cols-6 gap-1">
        <StatusChip task={task} onPick={(status) => change({ status })} />
        <AssigneeChip
          task={task}
          id={assigneeId}
          here={handed !== undefined || (details.data?.assignee_here ?? true)}
          onPick={(person) => change({ assignee_id: person?.id ?? null }, person?.name)}
        />
        <PriorityChip task={task} onPick={(priority) => change({ priority })} />
        <DayChip
          name="Start"
          Icon={ArrowRightFromLine}
          value={task.start ?? null}
          // A start past the due day takes it along; the server refuses the two crossed.
          onPick={(start) =>
            change(start && task.due && start > task.due ? { start, due: start } : { start })
          }
        />
        <DayChip
          name="Due"
          Icon={ArrowRightToLine}
          value={task.due ?? null}
          late={task.status_category !== 'done'}
          onPick={(due) =>
            change(due && task.start && due < task.start ? { start: due, due } : { due })
          }
        />
      </div>
      {planned && <p className="text-muted-foreground mt-2 text-caption">Planned {planned}</p>}
      {details.data ? (
        <DescriptionField key={ref} details={details.data} />
      ) : (
        <p className="text-muted-foreground mt-2 min-h-8 py-1.5">
          {details.isError ? errorMessage(details.error) : ''}
        </p>
      )}
      <p className="text-muted-foreground mt-2 text-caption">
        {details.data?.author_name ? `Made by ${details.data.author_name}, changed ` : 'Changed '}
        {relativeTime(task.updated)}
      </p>
    </div>
  )
}

const FIELD =
  'hover:bg-accent focus-visible:bg-card -mx-1.5 min-h-0 w-[calc(100%+0.75rem)] resize-none border-transparent px-1.5 py-1 dark:bg-transparent dark:hover:bg-accent'

/**
 * Keeps what is typed until it is saved: on leaving the field, and when the card closes around it,
 * which takes the field away without a blur.
 */
function useDraft(onSave: (text: string) => void) {
  const [draft, setDraft] = useState<string | null>(null)
  const latest = useRef({ draft, onSave })
  useEffect(() => {
    latest.current = { draft, onSave }
  })
  useEffect(
    () => () => {
      if (latest.current.draft !== null) latest.current.onSave(latest.current.draft)
    },
    [],
  )
  const save = () => {
    if (draft === null) return
    latest.current.draft = null
    setDraft(null)
    onSave(draft)
  }
  const drop = () => {
    latest.current.draft = null
    setDraft(null)
  }
  return { draft, setDraft, save, drop }
}

/** Esc leaves the field and not the card: caught before the card's own listener. */
function useEscape(active: boolean, onEscape: () => void) {
  const latest = useRef(onEscape)
  useEffect(() => {
    latest.current = onEscape
  })
  useEffect(() => {
    if (!active) return
    const listen = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      latest.current()
    }
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [active])
}

function TitleField({ value, onSave }: { value: string; onSave: (title: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const { draft, setDraft, save, drop } = useDraft((text) => {
    const title = text.split(/\s+/).filter(Boolean).join(' ')
    // A task always has a title: an emptied one comes back.
    if (title && title !== value) onSave(title)
  })
  useEscape(draft !== null, () => {
    drop()
    field.current?.blur()
  })
  return (
    <Textarea
      ref={field}
      aria-label="Title"
      rows={1}
      value={draft ?? value}
      maxLength={MAX_TITLE}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
        event.preventDefault()
        field.current?.blur()
      }}
      className={cn(FIELD, 'mt-1 text-sm leading-5 font-medium md:text-sm')}
    />
  )
}

/** Words that could not be saved, when there is no card left to show them in. */
function offerWords(text: string, reason: string) {
  toast.error('Description not saved', {
    description: reason,
    duration: Infinity,
    closeButton: true,
    action: { label: 'Copy my text', onClick: () => void navigator.clipboard.writeText(text) },
  })
}

function DescriptionField({ details }: { details: TaskDetails }) {
  const client = useQueryClient()
  const field = useRef<HTMLTextAreaElement>(null)
  // The version the person began to type over, not one that came while they typed.
  const seen = useRef(details.description_version)
  const [saving, setSaving] = useState<string | null>(null)
  // The last words on their way: what is typed next is compared with them, not with the stored.
  const last = useRef<string | null>(null)
  // Words that met somebody else's: both stay until the person picks.
  const [clash, setClash] = useState<{ mine: string; version: number } | null>(null)
  const open = useRef({ mounted: true, clash })
  useEffect(() => {
    open.current.clash = clash
  })
  useEffect(() => {
    const state = open.current
    state.mounted = true
    return () => {
      state.mounted = false
      if (state.clash) offerWords(state.clash.mine, 'Somebody else changed it meanwhile.')
    }
  }, [])

  const send = async (text: string, version: number) => {
    setSaving(text)
    last.current = text
    try {
      await writeTask(client, details.task, { description: text }, version)
      setClash(null)
      open.current.clash = null
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.code === 'description_changed' &&
        open.current.mounted
      ) {
        setClash({ mine: text, version: Number(error.details.description_version) })
        void client.invalidateQueries({ queryKey: ['task-details', taskRef(details.task)] })
      } else offerWords(text, errorMessage(error))
    } finally {
      if (last.current === text) {
        last.current = null
        setSaving(null)
      }
    }
  }
  const { draft, setDraft, save } = useDraft((text) => {
    if (text !== (last.current ?? details.description)) void send(text, seen.current)
  })
  useEscape(draft !== null, () => field.current?.blur())

  return (
    <>
      <Textarea
        ref={field}
        aria-label="Description"
        placeholder="Add a description"
        rows={1}
        value={draft ?? saving ?? clash?.mine ?? details.description}
        maxLength={MAX_DESCRIPTION}
        readOnly={clash !== null}
        onChange={(event) => {
          if (draft === null) seen.current = details.description_version
          setDraft(event.target.value)
        }}
        onBlur={save}
        onKeyDown={(event) => event.stopPropagation()}
        className={cn(FIELD, 'mt-1.5 max-h-52 py-1.5 text-ui leading-5 md:text-ui')}
      />
      {clash && (
        <div role="alert" className="bg-muted mt-1.5 flex flex-col gap-2 rounded-lg p-2">
          <p>Somebody else changed this description while you were writing. It now reads:</p>
          <p className="max-h-24 overflow-y-auto whitespace-pre-wrap">
            {details.description || 'Nothing'}
          </p>
          <div className="flex gap-1.5">
            <Button size="sm" onClick={() => void send(clash.mine, clash.version)}>
              Keep mine
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setClash(null)}>
              Keep theirs
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

/**
 * One field as a plate. Its place and size never depend on what it holds: a cell of a fixed grid,
 * the value cut with an ellipsis and whole in the tooltip. Empty, it reads as the field's name.
 */
function Chip({
  name,
  value,
  mark,
  wide,
  alert,
  ...props
}: {
  name: string
  value: string | null
  mark: ReactNode
  wide?: boolean
  alert?: boolean
} & Omit<ComponentProps<typeof Button>, 'value'>) {
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      data-chip={name}
      aria-label={`${name}: ${value ?? 'none'}`}
      title={value ? `${name}: ${value}` : name}
      {...props}
      className={cn(
        'w-full min-w-0 shrink justify-start gap-1.5 px-1.5 text-caption',
        wide ? 'col-span-3' : 'col-span-2',
        !value && 'text-muted-foreground font-normal',
        alert && 'text-destructive',
      )}
    >
      {mark}
      <span className="truncate">{value ?? name}</span>
    </Button>
  )
}

const icon = (Icon: LucideIcon, alert = false) => (
  <Icon strokeWidth={1.75} className={cn('size-3.5', !alert && 'text-muted-foreground')} />
)

const Dot = ({ category }: { category: Task['status_category'] }) => (
  <span aria-hidden className={cn('mx-0.5 size-2 shrink-0 rounded-full', STATUS_DOT[category])} />
)

/** The rows of a chip's list; the one in force is marked. */
function Options<T extends string>({
  label,
  options,
  value,
  none,
  onPick,
}: {
  label: string
  options: readonly { value: T; name: string; mark?: ReactNode }[]
  value: T | null
  /** What an empty field is called, when it may be empty. */
  none?: string
  onPick: (value: T | null) => void
}) {
  return (
    <div role="listbox" aria-label={label}>
      {options.map((option) => (
        <Button
          key={option.value}
          type="button"
          variant="row"
          size="row"
          role="option"
          aria-selected={option.value === value}
          onClick={() => onPick(option.value)}
        >
          {option.mark}
          <span className="truncate">{option.name}</span>
        </Button>
      ))}
      {none && (
        <Button
          type="button"
          variant="row"
          size="row"
          role="option"
          aria-selected={value === null}
          className="text-muted-foreground"
          onClick={() => onPick(null)}
        >
          {none}
        </Button>
      )}
    </div>
  )
}

function StatusChip({
  task,
  onPick,
}: {
  task: Task
  onPick: (status: TaskDetails['status']) => void
}) {
  const [open, setOpen] = useState(false)
  const now = STATUSES.find(({ category }) => category === task.status_category)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Chip
          name="Status"
          value={task.status_name}
          mark={<Dot category={task.status_category} />}
          wide
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-44 p-1">
        <Options
          label="Status"
          options={STATUSES.map((s) => ({ ...s, mark: <Dot category={s.category} /> }))}
          value={now?.value ?? null}
          onPick={(status) => {
            setOpen(false)
            if (status && status !== now?.value) onPick(status)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function PriorityChip({
  task,
  onPick,
}: {
  task: Task
  onPick: (priority: TaskDetails['priority']) => void
}) {
  const [open, setOpen] = useState(false)
  const now = PRIORITIES.find(({ name }) => name === task.priority_name)?.value ?? null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Chip name="Priority" value={task.priority_name} mark={icon(SignalHigh)} />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-40 p-1">
        <Options
          label="Priority"
          options={PRIORITIES}
          value={now}
          none="No priority"
          onPick={(priority) => {
            setOpen(false)
            if (priority !== now) onPick(priority)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function AssigneeChip({
  task,
  id,
  here,
  onPick,
}: {
  task: Task
  id?: string | null
  here: boolean
  onPick: (person: { id: string; name: string } | null) => void
}) {
  const [open, setOpen] = useState(false)
  const name = task.assignee_name
  const value = name && !here ? `${name} (left)` : name
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Chip name="Assignee" value={value} mark={icon(UserRound)} wide />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 gap-1 p-1">
        <People
          chosen={id ?? null}
          onPick={(person) => {
            setOpen(false)
            if (person?.id !== id) onPick(person)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function People({
  chosen,
  onPick,
}: {
  chosen: string | null
  onPick: (person: { id: string; name: string } | null) => void
}) {
  const [query, setQuery] = useState('')
  const me = useQuery({ queryKey: ['auth'], queryFn: getAuthStatus }).data?.me
  const all = useQuery({ queryKey: ['colleagues', ''], queryFn: () => findColleagues('') })
  const found = useQuery({
    queryKey: ['colleagues', query.trim()],
    queryFn: () => findColleagues(query.trim()),
    placeholderData: (previous) => previous,
  })
  const listed = found.data?.people ?? []
  // The person themselves first, and there even when the server's first page leaves them out:
  // most tasks are taken, not handed out.
  const people = [
    ...(me && (!query.trim() || listed.some((p) => p.id === me.id)) ? [me] : []),
    ...listed.filter((p) => p.id !== me?.id),
  ]
  return (
    <>
      {(all.data?.people.length ?? 0) > FEW && (
        <Input
          aria-label="Find a person"
          placeholder="Find a person"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()}
          className="h-8 text-ui md:text-ui"
          autoFocus
        />
      )}
      <Scroller className="max-h-60">
        <Options
          label="Assignee"
          options={people.map((p) => ({
            value: p.id,
            name: p.id === me?.id ? `${p.name} (you)` : p.name,
          }))}
          value={chosen}
          none="Nobody"
          onPick={(id) => onPick(people.find((p) => p.id === id) ?? null)}
        />
      </Scroller>
      {found.isError && (
        <p className="text-destructive px-2 text-ui">{errorMessage(found.error)}</p>
      )}
    </>
  )
}

function DayChip({
  name,
  Icon,
  value,
  late = false,
  onPick,
}: {
  name: string
  Icon: LucideIcon
  value: string | null
  /** Past days are late: red until the task is done. */
  late?: boolean
  onPick: (day: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const now = useToday()
  const alert = late && value !== null && parseDay(value) < now
  const thisYear = value?.slice(0, 4) === formatDay(now).slice(0, 4)
  // "Jan 5", and "Jan 5 ’28" in another year: the whole year does not fit the plate.
  const text = value && showDate(value).replace(/, \d\d(\d\d)$/, thisYear ? '' : ' ’$1')
  const pick = (day: string | null) => {
    setOpen(false)
    if (day !== value) onPick(day)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Chip
          name={name}
          value={text}
          mark={icon(Icon, alert)}
          alert={alert}
          title={value ? `${name}: ${formatDate(parseDay(value), true)}` : name}
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 gap-2 p-2">
        <DayForm name={name} value={value} onPick={pick} />
      </PopoverContent>
    </Popover>
  )
}

function DayForm({
  name,
  value,
  onPick,
}: {
  name: string
  value: string | null
  onPick: (day: string | null) => void
}) {
  const [typed, setTyped] = useState(value ?? '')
  const day = typed ? parseDay(typed) : undefined
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (typed) onPick(typed)
      }}
    >
      <DateInput
        aria-label={name}
        value={typed}
        onChange={setTyped}
        onKeyDown={(event) => event.stopPropagation()}
        className="h-8 text-ui md:text-ui"
      />
      <DayGrid
        at={day}
        chosen={day === undefined ? [] : [day]}
        onPick={(picked) => onPick(formatDay(picked))}
        label={`${name} day`}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start"
        disabled={!value}
        onClick={() => onPick(null)}
      >
        No date
      </Button>
    </form>
  )
}

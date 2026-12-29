import { useQueryClient } from '@tanstack/react-query'
import { OctagonAlert, Plus, TriangleAlert, Trash2, Users } from 'lucide-react'
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { addStageType, freeHue, storeStageType, type Person, type StageType } from '@/api/planning'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { DatesTip } from '@/modules/gantt/GanttBar'
import { tickStage } from '@/modules/gantt/done'
import { MAX_REASON } from '@/modules/gantt/schema'
import { FLAG_RING, flagOf, flagStage, openFlag, type FlagKind } from '@/modules/gantt/flags'
import { useReadOnly } from '@/canvas/readonly'
import { GUESS_EDGE, GUESS_FADE, type Guess } from '@/modules/gantt/follow'
import type { Row } from '@/modules/gantt/rows'
import { StagePeople, stagePeople, type Named } from '@/modules/gantt/StagePeople'
import { awayDuring, awayLine } from '@/modules/gantt/timeoff'
import {
  addStage,
  BARE,
  dragStage,
  gapAt,
  nextType,
  removeStage,
  shownStages,
  stageSpan,
  updateStage,
  type Stage,
} from '@/modules/gantt/stages'
import {
  barBox,
  countDays,
  dayAt,
  dragOnAxis,
  formatDay,
  formatSpan,
  stepDays,
  type Axis,
  type Grip,
  type Span,
} from '@/modules/gantt/timeline'
import { stageColors } from '@/planning/colors'
import { useZoom } from '@/modules/expanded'
import { cn } from '@/lib/utils'
import { restoreFocusForKeyboard } from '@/lib/input-modality'
import { toastError } from '@/lib/toast'

type Props = {
  row: Row
  axis: Axis
  types: StageType[]
  people: Person[]
  /** Assignees of this Gantt's tasks, offered in the popover until someone adds them. */
  assignees: string[]
  /** Names in a line under each stage instead of after its type. */
  below: boolean
  /** The row's name and, for a task, its live status; the tooltip names both. */
  label: string
  /** For a row without stages that follows the tracker: the side it has no date for. */
  guess?: Guess
  /** Where the bar's dates came from, under the dates in the tooltip. */
  notes?: string[]
  /** A done leaf: its bars are hatched and struck through. */
  done?: boolean
  onRow: (row: Row) => void
  /** A change that is not a drag: kept at once, never held as a drag's draft. */
  onCommit: (row: Row) => void
}

// A click without a drag adds one week: 7 days, or 5 with working days only.
const CLICK_WEEK = 7
const CLICK_WORK_WEEK = 5
const MOVE_PX = 3
// The `px-1.5` of the bar and the `px-0.5` of the line under it, both sides.
const BAR_PADDING = 12
const BELOW_PADDING = 4
// Widths of a stage's name and people by their text, shared by every bar on the page.
const textWidths = new Map<string, number>()
const MAX_WIDTHS = 5000
// A font that arrives late changes every width.
document.fonts?.addEventListener?.('loadingdone', () => textWidths.clear())

const sameDates = (a: Row, b: Row) =>
  a.start === b.start &&
  a.end === b.end &&
  (a.stages ?? []).every((s, i) => s.start === b.stages?.[i]?.start && s.end === b.stages?.[i]?.end)

/** A row cut into stages: drag across free days to add one, drag a stage to move or resize it. */
export function GanttStages({
  row,
  axis,
  types,
  people,
  assignees,
  below,
  label,
  guess,
  notes,
  done,
  onRow,
  onCommit,
}: Props) {
  const getZoom = useZoom()
  const [open, setOpen] = useState<string | null>(null)
  const [ghost, setGhost] = useState<Span | null>(null)
  const draw = useRef<{ day: number; gap: Span; x: number; left: number; zoom: number } | null>(
    null,
  )
  const stages = shownStages(row)
  const dayUnder = (clientX: number, left: number, zoom: number) =>
    dayAt((clientX - left) / zoom, axis)

  const startDraw = (event: PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.button !== 0) return
    event.stopPropagation()
    const zoom = getZoom()
    const left = event.currentTarget.getBoundingClientRect().left
    const day = dayUnder(event.clientX, left, zoom)
    const gap = gapAt(row, day)
    if (!gap) return
    event.currentTarget.setPointerCapture(event.pointerId)
    draw.current = { day, gap, x: event.clientX, left, zoom }
    setGhost({ start: day, end: day })
  }
  const moveDraw = (event: PointerEvent) => {
    const current = draw.current
    if (!current || Math.abs(event.clientX - current.x) < MOVE_PX) return
    const day = Math.min(
      Math.max(dayUnder(event.clientX, current.left, current.zoom), current.gap.start),
      current.gap.end,
    )
    setGhost({ start: Math.min(day, current.day), end: Math.max(day, current.day) })
  }
  const endDraw = (event: PointerEvent) => {
    const current = draw.current
    draw.current = null
    setGhost(null)
    if (!current) return
    const moved = Math.abs(event.clientX - current.x) >= MOVE_PX
    const span = moved
      ? (ghost ?? { start: current.day, end: current.day })
      : {
          start: current.day,
          end: Math.min(
            stepDays(axis, current.day, (axis.working ? CLICK_WORK_WEEK : CLICK_WEEK) - 1),
            current.gap.end,
          ),
        }
    const added = addStage(row, span, nextType(types, row, span.start))
    if (!added) return
    onRow(added.row)
    setOpen(added.id)
  }

  return (
    <div
      data-gantt-stages
      className="absolute inset-0 cursor-crosshair"
      onPointerDown={startDraw}
      onPointerMove={moveDraw}
      onPointerUp={endDraw}
      onPointerCancel={() => {
        draw.current = null
        setGhost(null)
      }}
    >
      {stages.map((stage) => (
        <StageBar
          key={stage.id}
          row={row}
          stage={stage}
          axis={axis}
          types={types}
          people={people}
          assignees={assignees}
          below={below}
          label={label}
          // Only the bar of a row without stages can be drawn from the tracker.
          guess={stage.id === BARE ? guess : undefined}
          notes={stage.id === BARE ? notes : undefined}
          done={done}
          open={open === stage.id}
          onOpen={(next) => setOpen(next ? stage.id : null)}
          onRow={onRow}
          onCommit={onCommit}
          onReopen={setOpen}
        />
      ))}
      {ghost && <Ghost span={ghost} axis={axis} />}
    </div>
  )
}

function Ghost({ span, axis }: { span: Span; axis: Axis }) {
  const box = barBox(span, axis)
  if (!box) return null
  return (
    <div
      aria-hidden
      className="border-primary bg-accent pointer-events-none absolute top-1.5 h-[22px] rounded-control border border-dashed"
      style={{ left: box.left, width: Math.max(box.width, 4) }}
    />
  )
}

type BarProps = {
  row: Row
  stage: Stage
  axis: Axis
  types: StageType[]
  people: Person[]
  assignees: string[]
  below: boolean
  label: string
  guess?: Guess
  notes?: string[]
  done?: boolean
  open: boolean
  onOpen: (open: boolean) => void
  onRow: (row: Row) => void
  onCommit: (row: Row) => void
  /** Keeps the popover on a stage whose id changed, as the bare bar's does on its first type. */
  onReopen: (id: string) => void
}

function StageBar({
  row,
  stage,
  axis,
  types,
  people,
  assignees,
  below,
  label,
  guess,
  notes,
  done,
  open,
  onOpen,
  onRow,
  onCommit,
  onReopen,
}: BarProps) {
  const getZoom = useZoom()
  const readOnly = useReadOnly()
  const drag = useRef<{
    x: number
    zoom: number
    grip: Grip
    span: Span
    // The row at the press, so dragging back within one drag brings pushed stages back.
    row: Row
    moved: boolean
    wasOpen: boolean
  } | null>(null)
  const [dragging, setDragging] = useState(false)
  const measure = useRef<HTMLSpanElement>(null)
  const bar = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [measured, setMeasured] = useState(0)
  const span = stageSpan(stage)
  const box = barBox(span, axis)
  const days = countDays(axis, span)
  const width = box ? Math.max(box.width, 4) : 0
  const type = types.find((t) => t.id === stage.type)
  const name = stage.type === '' ? 'No stage' : (type?.name ?? 'Unknown')
  const named = stagePeople(stage.people, people)
  const names = named.map((p) => p.name).join(', ')
  // A done stage is hatched on its own; a done row hatches all of its stages.
  const finished = Boolean(done || stage.done)
  // Work that is over raises no time off warning.
  const away = finished ? [] : awayDuring(span, stage.people, people).map(awayLine)
  const flag = openFlag(stage, Boolean(done))
  // Names that do not fit turn into a people button; the hidden copy says how wide they are,
  // once per text, since reading a width lays out the page and rows come and go as it scrolls.
  const textKey = `${below ? 1 : 0}|${name}|${names}`
  const known = named.length > 0 ? textWidths.get(textKey) : 0
  useLayoutEffect(() => {
    if (known !== undefined) return
    const text = measure.current?.offsetWidth ?? 0
    // Zero is a copy not laid out (a hidden board copy, tests): measured again next time.
    if (text > 0) {
      if (textWidths.size > MAX_WIDTHS) textWidths.clear()
      textWidths.set(textKey, text)
    }
    setMeasured(text)
  }, [textKey, known])
  const crowded =
    named.length > 0 && (known ?? measured) + (below ? BELOW_PADDING : BAR_PADDING) > width
  if (!box) return null

  const start = (grip: Grip) => (event: PointerEvent) => {
    // A viewer only hovers for the tooltip.
    if (readOnly || event.button !== 0) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      x: event.clientX,
      zoom: getZoom(),
      grip,
      span,
      row,
      moved: false,
      wasOpen: open,
    }
  }
  const move = (event: PointerEvent) => {
    const current = drag.current
    if (!current) return
    if (!current.moved && Math.abs(event.clientX - current.x) < MOVE_PX) return
    current.moved = true
    setDragging(true)
    const steps = Math.round((event.clientX - current.x) / current.zoom / axis.px)
    const wanted = dragOnAxis(axis, current.span, current.grip, steps)
    const next =
      stage.id === BARE
        ? { ...row, start: formatDay(wanted.start), end: formatDay(wanted.end) }
        : dragStage(current.row, stage.id, wanted, current.grip, event.altKey)
    if (sameDates(next, row)) return
    onRow(next)
  }
  const stop = () => {
    const current = drag.current
    drag.current = null
    setDragging(false)
    // The press moves focus to the canvas node, which may close the popover before the release.
    if (current && !current.moved) onOpen(!current.wasOpen)
  }
  const handlers = { onPointerMove: move, onPointerUp: stop, onPointerCancel: stop }
  // Only the bar itself: the people button inside keeps its own keys.
  const key = (event: KeyboardEvent) => {
    if (readOnly) return
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return
    // Space would scroll or pan the canvas, Enter would select the node.
    event.preventDefault()
    event.stopPropagation()
    // A held key repeats; only the first press toggles.
    if (event.repeat) return
    onOpen(!open)
  }

  return (
    // Its own box for `peer-hover`: siblings in one row would light every later stage's tip.
    <div className="contents">
      <Popover open={open} onOpenChange={onOpen}>
        <PopoverAnchor asChild>
          <div
            ref={bar}
            role="button"
            tabIndex={0}
            aria-haspopup={readOnly ? undefined : 'dialog'}
            aria-expanded={readOnly ? undefined : open}
            aria-label={`${name} stage of ${row.title || row.key || 'row'}`}
            aria-description={[
              formatSpan(span, days),
              flag &&
                `${flag.kind === 'blocker' ? 'Blocker' : 'Risk'}${flag.reason ? `: ${flag.reason}` : ''}`,
            ]
              .filter(Boolean)
              .join('. ')}
            data-bar
            onPointerDown={start('move')}
            onKeyDown={key}
            {...handlers}
            className={cn(
              'peer focus-visible:outline-primary absolute top-1.5 flex h-[22px] cursor-grab items-center overflow-hidden rounded-control px-1.5 text-caption leading-[22px] font-semibold whitespace-nowrap outline-offset-1 select-none focus-visible:outline-2 active:cursor-grabbing',
              !type && 'bg-card text-muted-foreground border font-medium',
              guess && GUESS_EDGE[guess],
              finished && 'done-hatch',
              box.clippedStart && 'rounded-l-none',
              box.clippedEnd && 'rounded-r-none',
              // The module is closed to a viewer's pointer; the bar opens for its tooltip only.
              readOnly && 'pointer-events-auto cursor-default active:cursor-default',
            )}
            data-guess={guess}
            data-done={finished || undefined}
            style={{
              left: box.left,
              width: Math.max(box.width, 4),
              ...(guess && GUESS_FADE[guess]),
              ...(type && stageColors(type.hue)),
              boxShadow: [
                // Over the type's own inset ring, so the warning wins.
                away.length > 0
                  ? 'inset 0 0 0 2px var(--destructive)'
                  : type && stageColors(type.hue).boxShadow,
                flag && FLAG_RING[flag.kind],
              ]
                .filter(Boolean)
                .join(', '),
            }}
            data-flag={flag?.kind}
          >
            {away.length > 0 && <AwayMark />}
            <span className="truncate">
              {name}
              {!below && !crowded && named.length > 0 && <Names named={named} lead=" · " />}
            </span>
            {/* Inside the bar's button: pointer only, the stage popover lists the same people. */}
            {!below && crowded && (
              <PeopleButton
                named={named}
                stage={name}
                // A viewer's bar opens for its tooltip only, not for clicks.
                className={cn('ml-auto', readOnly && 'pointer-events-none')}
                inBar
              />
            )}
            {!readOnly && !box.clippedStart && (
              <span
                aria-hidden
                onPointerDown={start('start')}
                className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize"
              />
            )}
            {!readOnly && !box.clippedEnd && (
              <span
                aria-hidden
                onPointerDown={start('end')}
                className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize"
              />
            )}
          </div>
        </PopoverAnchor>
        {known === undefined && (
          <span
            ref={measure}
            aria-hidden
            className="invisible absolute top-0 left-0 text-caption font-semibold whitespace-nowrap"
          >
            {below ? <Names named={named} /> : [name, <Names key="n" named={named} lead=" · " />]}
          </span>
        )}
        {below && named.length > 0 && (
          <div
            data-stage-people
            className="text-muted-foreground pointer-events-none absolute top-[30px] flex justify-center px-0.5 text-label leading-4"
            style={{ left: box.left, width }}
          >
            {crowded ? (
              <PeopleButton named={named} stage={name} className="pointer-events-auto" />
            ) : (
              <span className="truncate">
                <Names named={named} />
              </span>
            )}
          </div>
        )}
        <DatesTip
          span={span}
          axis={axis}
          note={`${names ? `${name} · ${names}` : name} · ${label}`}
          warnings={[
            ...(flag
              ? [
                  `${flag.kind === 'blocker' ? 'Blocker' : 'Risk'}${flag.reason ? `: ${flag.reason}` : ''}`,
                ]
              : []),
            ...away,
            ...(notes ?? []),
          ]}
          shown={dragging}
          left={box.left}
          right={box.left + box.width}
        />
        <PopoverContent
          ref={panel}
          side="bottom"
          align="start"
          className="w-72 p-3"
          // A press on the bar toggles the popover itself; closing here first would reopen it.
          onPointerDownOutside={(event) => {
            if (bar.current?.contains(event.target as Node)) event.preventDefault()
          }}
          // With no trigger to return to, a keyboard user's focus would drop to the page.
          onCloseAutoFocus={(event) => {
            restoreFocusForKeyboard(event)
            if (event.defaultPrevented) return
            event.preventDefault()
            const now = document.activeElement
            if (now && now !== document.body && !panel.current?.contains(now)) return
            bar.current?.focus({ preventScroll: true })
          }}
        >
          <StageForm
            row={row}
            stage={stage}
            dates={formatSpan(span, days)}
            types={types}
            people={people}
            assignees={assignees}
            away={away}
            onDone={stage.id === BARE ? undefined : (next) => onRow(tickStage(row, stage.id, next))}
            onFlag={
              stage.id === BARE || readOnly
                ? undefined
                : (kind, reason) => onCommit(flagStage(row, stage.id, flagOf(kind, reason)))
            }
            onRow={onRow}
            onReopen={onReopen}
            onClose={() => onOpen(false)}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}

/** The "!" before the type of a stage someone on it is away during. */
function AwayMark() {
  return (
    <span
      aria-label="Someone is away"
      className="bg-destructive text-card mr-1 inline-grid size-3 shrink-0 place-items-center rounded-full text-mark leading-none font-bold"
    >
      !
    </span>
  )
}

/** Who is on a stage too narrow for their names: a count that opens the list. */
function PeopleButton({
  named,
  stage,
  className,
  inBar,
}: {
  named: Named[]
  stage: string
  className?: string
  inBar?: boolean
}) {
  // Not a press on the bar: no drag, no stage popover.
  const own = (event: PointerEvent) => event.stopPropagation()
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${named.length} ${named.length === 1 ? 'person' : 'people'} on ${stage}`}
          aria-hidden={inBar || undefined}
          tabIndex={inBar ? -1 : undefined}
          onPointerDown={own}
          onPointerUp={own}
          className={cn(
            'hover:bg-foreground/10 flex shrink-0 cursor-pointer items-center gap-0.5 rounded-tag px-0.5 font-medium',
            className,
          )}
        >
          <Users className="size-3" strokeWidth={2} />
          {named.length}
        </button>
      </PopoverTrigger>
      <PopoverContent side="bottom" align="start" className="w-48 p-2 text-ui">
        <div className="text-muted-foreground px-1 pb-1 text-caption">People on {stage}</div>
        <ul>
          {named.map((p) => (
            <li key={p.id} className={cn('px-1 py-0.5', p.archived && 'opacity-60')}>
              {p.name}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

/** Names in a row; someone archived, or unknown here, reads muted. */
function Names({ named, lead = '' }: { named: Named[]; lead?: string }) {
  return (
    <span className="font-medium">
      {lead}
      {named.map((p, i) => (
        <Fragment key={p.id}>
          {i > 0 && ', '}
          <span className={cn(p.archived && 'opacity-60')}>{p.name}</span>
        </Fragment>
      ))}
    </span>
  )
}

function StageForm({
  row,
  stage,
  types,
  people,
  assignees,
  dates,
  away,
  onDone,
  onFlag,
  onRow,
  onReopen,
  onClose,
}: {
  row: Row
  stage: Stage
  /** "Mon Oct 5 – Fri Oct 16 · 10 days", counted as the Gantt counts. */
  dates: string
  types: StageType[]
  people: Person[]
  assignees: string[]
  /** "Anna is away Mon Oct 5 – Fri Oct 9", one per range that falls on the stage. */
  away: string[]
  /** Ticks this stage; undefined for the bar of a row without stages. */
  onDone?: (done: boolean) => void
  /** Sets this stage's risk or blocker; undefined for the bar of a row without stages. */
  onFlag?: (kind: FlagKind | null, reason: string) => void
  onRow: (row: Row) => void
  onReopen: (id: string) => void
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const active = types.filter((t) => !t.archived)
  // A person added through the API lands after the request: by then the row may have changed,
  // or the popover may be gone, so the edit reads what is current.
  const latest = useRef<{ row: Row; id: string; onRow: (row: Row) => void } | null>(null)
  useLayoutEffect(() => {
    latest.current = { row, id: stage.id, onRow }
  })
  useEffect(
    () => () => {
      latest.current = null
    },
    [],
  )
  const editPeople = (edit: (ids: string[]) => string[]) => {
    const now = latest.current
    const current = now && shownStages(now.row).find((s) => s.id === now.id)
    if (!now || !current) return
    const next = updateStage(now.row, current.id, { people: edit(current.people) })
    now.onRow(next)
    if (current.id === BARE && next.stages?.length) onReopen(next.stages[0].id)
  }

  // A type picked after an async add lands on the row as it is by then, edits since kept. Once
  // the form is closed there is no current row to apply it to, so the new type only joins the
  // list.
  const change = (part: Partial<Omit<Stage, 'id'>>) => {
    const now = latest.current
    if (!now) return
    const next = updateStage(now.row, now.id, part)
    now.onRow(next)
    // The bare bar turns into a stage with an id of its own; the popover follows it.
    if (now.id === BARE && next.stages?.length) onReopen(next.stages[0].id)
  }
  const pick = (type: string) => change({ type })
  const create = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || saving) return
    setSaving(true)
    try {
      const created = await addStageType({ name: trimmed, hue: freeHue(types) })
      storeStageType(queryClient, created)
      setAdding(false)
      setName('')
      pick(created.id)
    } catch (error) {
      toastError(error as Error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-2.5 text-ui">
      <div className="font-semibold">
        Stage{' '}
        <span className="text-muted-foreground text-caption font-normal">
          in {row.title || row.key}
        </span>
      </div>
      <div role="group" aria-label="Stage type" className="flex flex-wrap gap-1">
        {active.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={t.id === stage.type}
            onClick={() => pick(t.id)}
            className={cn(
              'rounded-control px-2 py-0.5 text-caption font-medium',
              t.id === stage.type && 'ring-primary ring-2',
            )}
            style={stageColors(t.hue)}
          >
            {t.name}
          </button>
        ))}
        {!adding && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="text-muted-foreground hover:text-foreground rounded-control border border-dashed px-2 py-0.5 text-caption"
          >
            <Plus className="mr-0.5 inline size-3" />
            New type
          </button>
        )}
      </div>
      {adding && (
        <form onSubmit={create} className="flex gap-1.5">
          <Input
            autoFocus
            aria-label="New stage type"
            placeholder="Type name, e.g. Testing"
            maxLength={40}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="h-8"
          />
          <Button type="submit" size="sm" disabled={!name.trim() || saving}>
            Add
          </Button>
        </form>
      )}
      <div className="flex items-center gap-2">
        <span className="text-muted-foreground flex-1 text-caption tabular-nums">{dates}</span>
        {onDone && (
          <label className="flex cursor-pointer items-center gap-1.5 text-caption">
            <Checkbox
              checked={stage.done === true}
              onCheckedChange={(checked) => onDone(checked === true)}
              className="data-checked:border-status-done-foreground data-checked:bg-status-done-foreground size-3.5"
            />
            Done
          </label>
        )}
      </div>
      {onFlag && <FlagField flag={stage.flag} onFlag={onFlag} />}
      {away.map((line) => (
        <p key={line} className="text-destructive text-caption">
          {line}
        </p>
      ))}
      <StagePeople
        chosen={stage.people}
        people={people}
        assignees={assignees}
        onAdd={(id) => editPeople((ids) => (ids.includes(id) ? ids : [...ids, id]))}
        onRemove={(id) => editPeople((ids) => ids.filter((other) => other !== id))}
      />
      <p className="text-muted-foreground text-caption">
        Stage types are shared by every board. The task in the tracker stays as it is.
      </p>
      {stage.id !== BARE && (
        <div className="flex justify-end">
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={() => {
              onClose()
              onRow(removeStage(row, stage.id))
            }}
          >
            <Trash2 className="size-3.5" />
            Delete stage
          </Button>
        </div>
      )}
    </div>
  )
}

const KINDS: { kind: FlagKind | null; label: string }[] = [
  { kind: null, label: 'None' },
  { kind: 'risk', label: 'Risk' },
  { kind: 'blocker', label: 'Blocker' },
]

/** Risk or blocker and why; the reason is kept on blur, Enter or when the popover closes. */
function FlagField({
  flag,
  onFlag,
}: {
  flag: Stage['flag']
  onFlag: (kind: FlagKind | null, reason: string) => void
}) {
  const kind = flag?.kind ?? null
  const [draft, setDraft] = useState(flag?.reason ?? '')
  const saved = (flag?.reason ?? '').trim()
  const pending = useRef<(() => void) | null>(null)
  // A reason changed elsewhere shows here unless this person is typing one.
  useEffect(() => {
    if (!pending.current) setDraft(flag?.reason ?? '')
  }, [flag?.reason])
  const commit = () => {
    pending.current = null
    if (kind && draft.trim() !== saved) onFlag(kind, draft)
  }
  // Cleared, here or by someone else: nothing typed is left to keep or to bring back.
  useEffect(() => {
    if (kind) return
    pending.current = null
    setDraft('')
  }, [kind])
  useLayoutEffect(() => {
    if (pending.current) pending.current = commit
  })
  useEffect(() => () => pending.current?.(), [])
  return (
    <div className="flex flex-col gap-1.5">
      <div role="group" aria-label="Stage status" className="flex items-center gap-1">
        <span className="text-muted-foreground mr-1 text-caption">Status</span>
        {KINDS.map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={kind === option.kind}
            onClick={() => {
              pending.current = null
              const reason = option.kind ? draft : ''
              if (option.kind === kind && reason.trim() === saved) return
              onFlag(option.kind, reason)
            }}
            // Keeps the field's focus, so its blur does not write the old kind first.
            onPointerDown={(event) => event.preventDefault()}
            className={cn(
              'hover:bg-accent flex items-center gap-1 rounded-control border px-2 py-0.5 text-caption',
              kind === option.kind && 'border-primary bg-accent font-medium',
            )}
          >
            {option.kind === 'risk' && <TriangleAlert className="text-warning size-3" />}
            {option.kind === 'blocker' && <OctagonAlert className="text-destructive size-3" />}
            {option.label}
          </button>
        ))}
      </div>
      {kind && (
        <Input
          aria-label={kind === 'blocker' ? 'Why is it blocked' : 'What is the risk'}
          placeholder={kind === 'blocker' ? 'Why is it blocked?' : 'What is the risk?'}
          value={draft}
          onChange={(event) => {
            // Counted in code points, as the schema and the backend count, not UTF-16 units.
            setDraft([...event.target.value].slice(0, MAX_REASON).join(''))
            pending.current = commit
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            commit()
          }}
          className="h-8"
        />
      )}
    </div>
  )
}

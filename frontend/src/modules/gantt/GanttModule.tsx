import { useStoreApi, type XYPosition } from '@xyflow/react'
import {
  CalendarRange,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Diamond,
  Plus,
  Users,
  SlidersHorizontal,
} from 'lucide-react'
import {
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { toast } from 'sonner'
import { getRelations, type Relations, type Task } from '@/api/tasks'
import { useReadOnly } from '@/canvas/readonly'
import { taskRef, TasksContext } from '@/canvas/tasks-context'
import { DayFields } from '@/calendar/DayFields'
import { MenuPages } from '@/components/MenuPages'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { GanttAdd } from '@/modules/gantt/GanttAdd'
import { GanttBar } from '@/modules/gantt/GanttBar'
import { GanttColumns } from '@/modules/gantt/GanttColumns'
import { GanttFilters } from '@/modules/gantt/GanttFilters'
import { GanttLabel } from '@/modules/gantt/GanttLabel'
import { GanttStages } from '@/modules/gantt/GanttStages'
import {
  DragGhost,
  DragStore,
  DragStoreContext,
  FadeForVisit,
  FadeWhileDragging,
  LassoBox,
  Placeholder,
  Shift,
} from '@/modules/gantt/drag-store'
import { useRowDrag } from '@/modules/gantt/useRowDrag'
import { dropTarget, select } from '@/modules/gantt/drag'
import { joinPeers, type DropPeer } from '@/modules/gantt/drop-peers'
import { duplicateBranch, moveAcross, sameWork, type Place } from '@/modules/gantt/move'
import { RowMenu, type RowActions } from '@/modules/gantt/RowMenu'
import { reducedMotion } from '@/canvas/fly'
import { activeFilters, FILTER_BAR, shownRows, withFilters } from '@/modules/gantt/filters'
import { ConnectHandle, Links, type BarPlace, type Point } from '@/modules/gantt/Links'
import { Milestone } from '@/modules/gantt/Milestone'
import {
  detachEdited,
  drift,
  follows,
  followTracker,
  trackedKey,
  trackerDates,
  trackerSpan,
  withFollow,
  type Tracked,
} from '@/modules/gantt/follow'
import { leafDone, progress, syncDone, tickRow } from '@/modules/gantt/done'
import { branchFlags, rowFlags } from '@/modules/gantt/flags'
import {
  addLink,
  addMilestone,
  MAX_MILESTONES,
  removeLink,
  removeMilestone,
  updateMilestone,
} from '@/modules/gantt/plan'
import {
  addRows,
  axisOf,
  FOOTER,
  HEADER,
  HEADER_ROW,
  LABEL_WIDTH,
  makeRow,
  BOARD_ROWS,
  MAX_ROWS,
  fitLabel,
  fitToPlan,
  panelSticks,
  roomyLabel,
  range,
  ROW_HEIGHT,
  rowHeight,
  rowTask,
  timelineLeft,
  updateRow,
  type Row,
} from '@/modules/gantt/rows'
import { boardColumns, trackerValues } from '@/modules/gantt/fields'
import { TaskSort } from '@/modules/gantt/GanttSort'
import { END, NAME, nextSort, sortTree, START, useSort, type SortValue } from '@/modules/gantt/sort'
import { ganttSchema, type Edit, type GanttContent } from '@/modules/gantt/schema'
import { newId } from '@/lib/id'
import { land, withRules, type Brought, type Landed } from '@/modules/gantt/bring'
import {
  BringWindow,
  below,
  blocks,
  chosen,
  fromRule,
  inOrder,
  type Block,
  type Rule,
} from '@/modules/gantt/BringWindow'
import { pushDependents } from '@/modules/gantt/push'
import { overFull } from '@/modules/gantt/size'
import { fitLeaves, fitStages, replayStages, spreadStages } from '@/modules/gantt/stages'
import { TimeOffLane } from '@/modules/gantt/TimeOffLane'
import { laneHeight, timeOffLane } from '@/modules/gantt/timeoff'
import {
  addChild,
  indentAll,
  liftRemove,
  removeBranch,
  moveSubtree,
  foldAll,
  moveRows,
  movingRows,
  outdentAll,
  shiftBranch,
  branchSpan,
  resizeParent,
} from '@/modules/gantt/tree'
import {
  barBox,
  extend,
  fitsRange,
  formatDay,
  header,
  isWeekend,
  parseDay,
  today,
  xOf,
  type Axis,
  type Cell,
  type Span,
  type Scale,
} from '@/modules/gantt/timeline'
import type { ModuleControlsProps, ModuleViewProps } from '@/modules/types'
import { ExpandedIdContext, ExpandModuleContext, useZoom } from '@/modules/expanded'
import { useRowView } from '@/modules/gantt/useRowWindow'
import { Windowed } from '@/modules/gantt/Windowed'
import { ColumnResizer } from '@/modules/gantt/ColumnResizer'
import { cn } from '@/lib/utils'
import { didOnboarding } from '@/onboarding/done'
import { usePlanning } from '@/planning/context'
import { openSettings } from '@/settings/store'
import { keyInText, shortKey } from '@/sources/registry'

type Props = ModuleViewProps<GanttContent>

// Rows dropped on the board together go in a column, each this far below the one before, in
// board pixels: a card at its usual height and a sticky note at the board's size, plus a gap.
const EJECTED = { card: 96, note: 200, gap: 16 }
// The tallest gap, in rows, a Gantt opens for rows of another one.
const VISIT_GAP = 3
// Tells every Gantt in the tab that one of them has picked rows, so only one selection is live.
const PICKED = 'tiko:gantt-rows-picked'
// A label narrower than this would be clipped to nonsense, so the cell stays blank.
const MIN_LABEL_PX = 40
const SCALES: { scale: Scale; label: string }[] = [
  { scale: 'day', label: 'Days' },
  { scale: 'week', label: 'Weeks' },
  { scale: 'month', label: 'Months' },
  { scale: 'quarter', label: 'Quarters' },
]

/** Header cells in pixels; a cell of hidden weekend days only is left out. */
function placed(cells: Cell[], axis: Axis) {
  return cells.flatMap((cell) => {
    const from = axis.range.start + cell.from
    const left = xOf(axis, from)
    const width = xOf(axis, from + cell.span) - left
    return width > 0 ? [{ ...cell, left, width }] : []
  })
}

function HeaderRow({ cells, top }: { cells: ReturnType<typeof placed>; top: boolean }) {
  return (
    <div className={cn('relative', !top && 'border-t')} style={{ height: HEADER_ROW }}>
      {cells.map((cell) => (
        <div
          key={cell.from}
          className={cn(
            'absolute inset-y-0 truncate border-l px-1.5 text-center text-caption leading-6',
            top ? 'text-foreground font-semibold' : 'text-muted-foreground',
          )}
          style={{ left: cell.left, width: cell.width }}
        >
          {cell.width >= MIN_LABEL_PX && cell.label}
        </div>
      ))}
    </div>
  )
}

export function GanttModule({
  id,
  content: stored,
  width,
  height: viewHeight,
  selected,
  expanded,
  onChange: write,
  host,
}: Props) {
  const tasks = useContext(TasksContext)
  // The board's copy of a Gantt open over the board sleeps under it.
  const asleep = useContext(ExpandedIdContext) === id && !expanded
  const planning = usePlanning()
  const readOnly = useReadOnly()
  const taskOf = (row: Row) => {
    const task = rowTask(row)
    return task && tasks[taskRef(task)]
  }
  // Following rows show their task's dates; the board keeps them outside undo, so a guest of a
  // public link, who cannot read the tracker, sees the same bars.
  const base = followTracker(stored, taskOf)
  const latest = useRef(base)
  const saved = useRef(stored)
  // Before any passive cleanup: a stage field that unmounts with a reason still to keep writes
  // onto the plan as it is now, so a stage someone removed meanwhile stays removed.
  useLayoutEffect(() => {
    latest.current = base
    saved.current = stored
  })
  // Written when this tab's own tracker data changes, not on every change of the board: two
  // editors whose snapshots differ for a moment would otherwise overwrite each other in turn.
  const tracked = trackedKey(stored, taskOf)
  useEffect(() => {
    // Asleep under the open view, this copy may hold an older plan: the open one syncs.
    if (!readOnly && !asleep && latest.current !== saved.current)
      host.syncContent(id, latest.current, saved.current)
  }, [tracked, readOnly, asleep, host, id])
  const setFollow = (ids: string[], follow: boolean) => {
    const now = latest.current
    write({
      ...now,
      rows: now.rows.map((r) => (ids.includes(r.id) ? withFollow(r, follow) : r)),
    })
  }
  // Every change passes here, so no tree edit leaves a leaf apart from its stages, a bar a
  // person moved keeps the dates they gave it, and rows waiting for it make way.
  const settle = (next: GanttContent) => {
    const { content: made, pushed } = pushDependents(base, fitLeaves(syncDone(next)))
    return { pushed, ...detachEdited(base, made) }
  }
  // A drag keeps its change as an edit of the plan and draws it each frame; on release it is
  // written once, on the plan as it is then, so others' edits made meanwhile stay.
  const [dragged, setDragged] = useState<{ edit: Edit } | null>(null)
  const draft = useRef<Edit | null>(null)
  const held = useRef<Set<string> | null>(null)
  // The pointer whose press holds the draft: another finger lifted elsewhere does not end it.
  const pressed = useRef<number | null>(null)
  const dropped = useRef(false)
  const edited = dragged ? settle(dragged.edit(base)).content : base
  // A viewer folds rows for themselves only: the board keeps the editors' fold.
  const [ownFold, setOwnFold] = useState<Record<string, boolean>>({})
  const content =
    readOnly && Object.keys(ownFold).length > 0
      ? {
          ...edited,
          rows: edited.rows.map((r) => (r.id in ownFold ? { ...r, collapsed: ownFold[r.id] } : r)),
        }
      : edited
  const fold = (next: GanttContent) => {
    if (!readOnly) return onChange(next)
    // Only the rows they changed: an editor's later fold of any other row still reaches them.
    const shown = new Map(content.rows.map((r) => [r.id, Boolean(r.collapsed)]))
    const changed = next.rows.filter((r) => shown.get(r.id) !== Boolean(r.collapsed))
    setOwnFold((prev) => ({
      ...prev,
      ...Object.fromEntries(changed.map((r) => [r.id, Boolean(r.collapsed)])),
    }))
    return true
  }
  const drag = (edit: Edit) => {
    if (pressed.current === null) return onChange(edit(latest.current))
    if (dropped.current) return
    // Filters pick rows as the plan was at the press, until the drop: a bar dragged past today
    // under Overdue, or a task the tracker closes meanwhile, keeps its row on screen.
    if (!draft.current)
      held.current = new Set(shownRows(latest.current, planning, taskOf).map(({ row }) => row.id))
    draft.current = edit
    setDragged({ edit })
  }
  const dropDrag = () => {
    draft.current = null
    setDragged(null)
  }
  useEffect(() => {
    const release = (event: globalThis.PointerEvent) => {
      if (pressed.current !== null && event.pointerId !== pressed.current) return
      pressed.current = null
      const edit = draft.current
      dropDrag()
      if (!edit) return
      // A drag of a row someone removed meanwhile changes nothing, so nothing is written.
      const next = edit(latest.current)
      if (next !== latest.current) onChangeNow.current(next)
    }
    const cancel = (event: Event) => {
      if (event instanceof globalThis.PointerEvent && event.pointerId !== pressed.current) return
      pressed.current = null
      dropDrag()
    }
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
    }
  }, [])
  // Esc drops the drag before anything else hears it; the rest of the press changes nothing.
  const dragging = dragged !== null
  useEffect(() => {
    if (!dragging) return
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopImmediatePropagation()
      dropped.current = true
      dropDrag()
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [dragging])
  /** False when the plan is full and nothing was written. */
  const onChange = (next: GanttContent): boolean => {
    const { content: kept, pushed, detached } = settle(next)
    if (overFull(base, kept)) return false
    write(kept)
    if (pushed.length > 0) {
      toast(
        pushed.length === 1
          ? 'Moved 1 waiting bar later'
          : `Moved ${pushed.length} waiting bars later`,
        { id: 'gantt-pushed' },
      )
    }
    if (detached.length === 0) return true
    toast(
      detached.length === 1
        ? 'The bar keeps your dates now, not the tracker’s'
        : `${detached.length} bars keep your dates now, not the tracker’s`,
      { action: { label: 'Undo', onClick: () => setFollow(detached, true) } },
    )
    return true
  }
  const [fresh, setFresh] = useState<string | null>(null)
  const [store] = useState(() => new DragStore())
  const rootEl = useRef<HTMLDivElement>(null)
  const token = useId()
  const flowStore = useStoreApi()
  const rowsEl = useRef<HTMLDivElement>(null)
  const ghostEl = useRef<HTMLDivElement>(null)
  const getZoom = useZoom()
  const [picked, setPicked] = useState<string | null>(null)
  // Rows picked in the task column: this tab's own, never stored or sent.
  const [rowsPicked, setRowsPicked] = useState<ReadonlySet<string>>(() => new Set())
  const anchor = useRef<string | null>(null)
  const [wire, setWire] = useState<{ from: Point; to: Point } | null>(null)
  const todayLine = useRef<HTMLDivElement>(null)
  const opened = useRef(false)
  const span = range(content)
  const { start, end } = span
  const axis = axisOf(content, width, planning, expanded)
  const cells = header(start, end, content.scale, axis.working)
  const top = placed(cells.top, axis)
  const bottom = placed(cells.bottom, axis)
  // Shaded like a weekend, on days the Gantt shows.
  const daysOff = [...axis.off].filter((day) => day >= start && day <= end && !isWeekend(day))
  const now = today()
  // On the board the columns that do not fit wait for the expanded view.
  const fit = expanded ? undefined : width
  const drawn = expanded ? roomyLabel(content, width) : content
  const left = timelineLeft(drawn, planning.enabled, fit)
  const fitted = fitLabel(drawn, planning.enabled, fit)
  const labelWidth = fitted.labelWidth
  const { shown: shownColumns, hidden: hiddenColumns } = boardColumns(fitted, fit)
  const sticks = expanded && panelSticks(content, planning.enabled, width)
  const todayX = xOf(axis, now)
  // Expanded, the plan opens with today in the middle of the timeline, once.
  useEffect(() => {
    if (!expanded || opened.current || width <= 0) return
    opened.current = true
    const scroller = todayLine.current?.closest('[data-expanded-scroll]')
    if (scroller)
      scroller.scrollLeft = sticks ? todayX - (width - left) / 2 : left + todayX - width / 2
  }, [expanded, todayX, width, left, sticks])
  const before = extend(start, content.scale, 'start')
  const after = extend(end, content.scale, 'end')
  const height = rowHeight(content, planning.enabled)
  const away = timeOffLane(content, planning, span)
  const lane = laneHeight(away.lanes)
  const assignees = [
    ...new Set(content.rows.flatMap((row) => taskOf(row)?.assignee_name ?? [])),
  ].sort()
  const full = content.rows.length >= MAX_ROWS
  // A disabled button gave no reason, so people took the full plan for a bug.
  const sayFull = () =>
    toast(`A Gantt holds up to ${MAX_ROWS} rows. Remove some to add more.`, { id: 'gantt-full' })
  // A person's own order on screen; the board keeps the order people dragged rows into.
  const [storedSort, setSort] = useSort(id)
  const sort = storedSort.filter(
    ({ key }) =>
      key === NAME ||
      key === START ||
      key === END ||
      (planning.enabled && (content.columns ?? []).includes(key)),
  )
  const sorted = sort.length > 0
  const onSort = (key: string, add: boolean) => setSort(nextSort(sort, key, add))
  const spanAt = sort.some(({ key }) => key === START || key === END)
    ? new Map(content.rows.map((r, i) => [r.id, i]))
    : null
  const byId = sorted ? new Map(content.rows.map((r) => [r.id, r])) : null
  // As the cell shows it: an empty own value takes the nearest ancestor's (tracker ones never do).
  const ownValue = (row: Row, key: string) => {
    for (let at: Row | undefined = row; at; at = at.parent ? byId!.get(at.parent) : undefined) {
      const value = at.values?.[key]
      if (value) return value
    }
    return ''
  }
  const sortValue = (row: Row, key: string): SortValue => {
    // The name the task column shows: a task's summary, else the row's own title.
    if (key === NAME)
      return (row.key ? taskOf(row)?.summary : row.title) || row.key || row.title || null
    if (key === START || key === END) {
      const span = branchSpan(content.rows, spanAt!.get(row.id)!)
      return key === START ? span.start : span.end
    }
    const field = planning.fields.find((f) => f.id === key)
    if (!field) return null
    const text =
      field.kind === 'tracker' ? trackerValues(field, taskOf(row)).join(', ') : ownValue(row, key)
    if (!text) return null
    if (field.type === 'number') {
      const n = Number(text)
      return Number.isFinite(n) ? n : text
    }
    if (field.type === 'list') {
      const at = field.options.indexOf(text)
      return at < 0 ? text : at
    }
    return text
  }
  const ordered = (plan: GanttContent) =>
    sorted ? { ...plan, rows: sortTree(plan.rows, sort, sortValue) } : plan
  const heldIds = dragged ? held.current : null
  const visible = heldIds
    ? shownRows(withFilters(ordered(content), {}), planning, taskOf).filter(({ row }) =>
        heldIds.has(row.id),
      )
    : shownRows(ordered(content), planning, taskOf)
  const sayNoMove = () => toast('Clear the sort to move rows', { id: 'gantt-sorted' })
  const capped = expanded ? visible : visible.slice(0, BOARD_ROWS)
  const more = visible.length - capped.length
  const filtered = activeFilters(content, planning.enabled) !== null
  const nested = content.rows.some((r) => r.parent)
  const indexOf = new Map(content.rows.map((r, i) => [r.id, i]))
  const barSpan = (row: Row) => branchSpan(content.rows, indexOf.get(row.id)!)
  const bars = new Map<string, BarPlace>()
  capped.forEach(({ row }, i) => {
    const rowSpan = barSpan(row)
    const box = barBox(rowSpan, axis)
    if (!box) return
    // Bars keep to the top of a taller row; the names sit under them.
    const y = lane + i * height + ROW_HEIGHT / 2
    bars.set(row.id, { left: box.left, right: box.left + box.width, y, span: rowSpan })
  })
  const link = (from: string, target: Element | null) => {
    const to = target?.closest('[data-gantt-row]')?.getAttribute('data-gantt-row')
    const next = to ? addLink(content, from, to) : null
    if (next) onChange(next)
  }
  // A parent's bar moves its whole branch, or stretches its own dates around its children.
  const onParentSpan = (row: Row, next: Span) =>
    drag((plan) => {
      const at = plan.rows.findIndex((r) => r.id === row.id)
      if (at < 0) return plan
      const current = branchSpan(plan.rows, at)
      return next.end - next.start === current.end - current.start
        ? shiftBranch(plan, row.id, next.start - current.start)
        : resizeParent(plan, row.id, next)
    })

  const [bring, setBring] = useState<{
    /** A new window for every bring, so a choice never carries over to another task. */
    id: number
    asked: Task[]
    relations: Relations
    fresh: Set<string>
    later?: boolean
    /** Blocks to ask about; the others were brought by their rule. */
    only?: Set<string>
  } | null>(null)
  const sessions = useRef(0)
  const openBring = (next: Omit<NonNullable<typeof bring>, 'id'>) =>
    setBring({ ...next, id: ++sessions.current })
  // A bring a rule does by itself lands after a tracker call: on the plan as it is by then.
  const onChangeNow = useRef(onChange)
  useEffect(() => {
    onChangeNow.current = onChange
  })
  const plannedIn = (plan: GanttContent) => (task: Task) =>
    plan.rows.some((r) => r.key === task.key && (!r.source || r.source === task.source))
  const landOn = (plan: GanttContent, items: Brought[], fresh: ReadonlySet<string>) =>
    land(plan, items, fresh, { row: (task) => makeRow(plan, task), linkId: newId })
  const undoBring = (before: GanttContent, out: Landed) => {
    // Back as before the bring when nothing else changed since; else only its own rows go.
    const now = latest.current
    if (now.rows === out.content.rows) return onChangeNow.current(before)
    let back = out.added.reduce((c, id) => removeBranch(c, id), now)
    for (const id of out.moved) back = moveSubtree(back, id, null, 0)
    // Lines it drew between rows that stay go too.
    const drawn = new Set(out.lineIds)
    back = { ...back, links: back.links.filter((l) => !drawn.has(l.id)) }
    onChangeNow.current(back)
  }
  const told = (out: Landed) => {
    const count = out.added.length + out.moved.length
    return [
      count && `${count} ${count === 1 ? 'task' : 'tasks'}`,
      out.lines && `${out.lines} ${out.lines === 1 ? 'line' : 'lines'}`,
    ]
      .filter(Boolean)
      .join(' and ')
  }
  const askBring = (asked: Task[], fresh: Set<string>, later = false) =>
    getRelations(
      asked.map((t) => ({ key: t.key, source: t.source })),
      true,
    )
      .then(async (relations) => {
        if (!Object.keys(relations.sources).length) {
          if (later) toast('Nothing under or linked to this task in the tracker')
          return
        }
        if (later) return openBring({ asked, relations, fresh, later })
        const rules = latest.current.bring ?? {}
        const list = blocks(relations, asked, plannedIn(latest.current))
        const ruled = list.filter((b) => rules[b.id]?.groups.some((g) => g.on))
        const rest = new Set(list.filter((b) => !ruled.includes(b)).map((b) => b.id))
        if (ruled.length && !(await byRule(asked, relations, fresh, ruled, rules))) {
          // The rule's bring does not fit the plan: ask instead.
          return openBring({ asked, relations, fresh })
        }
        if (rest.size) openBring({ asked, relations, fresh, only: rest })
      })
      .catch(() => {
        if (later) return toast('The tracker did not answer. Try again in a moment.')
        // Said out loud: a silent miss reads as "nothing linked" when the tracker was only slow.
        toast('Could not check the tracker for tasks under or linked to it', {
          action: { label: 'Try again', onClick: () => void askBring(asked, fresh) },
        })
      })
  /** Brings what the plan's rules say for these blocks; false when it would not fit. */
  const byRule = async (
    asked: Task[],
    relations: Relations,
    fresh: Set<string>,
    ruled: Block[],
    rules: Record<string, Rule>,
  ) => {
    const first = chosen(
      relations,
      ruled,
      Object.fromEntries(ruled.map((b) => [b.id, fromRule(b, rules[b.id])])),
    )
    // One more level only under the blocks whose rule asks for it.
    const deep = ruled.filter((b) => rules[b.id].deeper)
    const refs = deep.length
      ? chosen(
          relations,
          deep,
          Object.fromEntries(deep.map((b) => [b.id, fromRule(b, rules[b.id])])),
        ).underTasks.map((t) => ({ key: t.key, source: t.source }))
      : []
    const second = refs.length ? below(await getRelations(refs)) : { items: [], tasks: [] }
    const before = latest.current
    const out = landOn(before, inOrder(first, second), fresh)
    if (out.deep + out.full > 0) return false
    // A plan too big in bytes takes nothing: the window offers the choice instead.
    if (!onChangeNow.current(out.content)) return false
    host.addTasks([...first.tasks, ...second.tasks])
    const what = told(out)
    if (!what) return true
    const keys = ruled.flatMap((b) => [...b.keys])
    toast(`Added ${keys.length === 1 ? keys[0] : `${keys.length} tasks`} with ${what}`, {
      action: { label: 'Undo', onClick: () => undoBring(before, out) },
      cancel: {
        label: 'Change',
        onClick: () => {
          undoBring(before, out)
          openBring({ asked, relations, fresh, only: new Set(ruled.map((b) => b.id)) })
        },
      },
    })
    return true
  }
  const addTasks = (list: Task[]) => {
    didOnboarding('gantt_task')
    host.addTasks(list)
    const next = addRows(
      content,
      list.map((task) => makeRow(content, { key: task.key, source: task.source })),
    )
    onChange(next)
    const had = new Set(content.rows.map((r) => r.id))
    const fresh = new Set(next.rows.filter((r) => !had.has(r.id)).map((r) => r.id))
    // Tasks under and linked to the new ones in their tracker are offered right after (spec 059).
    askBring(list, fresh)
  }
  const landBring = (items: Brought[]) => landOn(content, items, bring?.fresh ?? new Set())
  const bringFor = (task: Task | undefined) =>
    task && task.state === 'ok' && !readOnly ? () => askBring([task], new Set(), true) : undefined
  const inPlan = plannedIn(content)
  const bringAlong = (items: Brought[], tasks: Task[], remember: Record<string, Rule | null>) => {
    const before = content
    const out = landBring(items)
    // A plan too big in bytes keeps the window open: the toast says why.
    if (!onChange(withRules(out.content, remember))) return
    host.addTasks(tasks)
    setBring(null)
    const what = told(out)
    if (what) {
      toast(`Brought ${what} along`, {
        action: { label: 'Undo', onClick: () => undoBring(before, out) },
      })
    }
  }
  // Rows dropped on the board go in a column from the drop point, in plan order; a parent takes
  // its branch along, as it does when dragged inside the plan.
  const eject = (ids: string[], screen: XYPosition) => {
    const zoom = getZoom()
    const { moving } = movingRows(content.rows, ids)
    let next = content
    // Where the next one starts; a card hangs from its point, a note is centred on it.
    let top: number | null = null
    content.rows.forEach((row) => {
      if (!moving.has(row.id)) return
      const id = row.id
      const task = rowTask(row)
      const half = (EJECTED.note / 2) * zoom
      const y = top === null ? screen.y : task ? top : top + half
      const at = { x: screen.x, y }
      if (task) host.ejectCard(task, at)
      else host.ejectNote(row.title, at)
      top = (task ? y + EJECTED.card * zoom : y + half) + EJECTED.gap * zoom
      next = liftRemove(next, id)
    })
    onChange(next)
  }
  const addChildRow = (parentId: string) => {
    if (full) return sayFull()
    const row = makeRow(content, {})
    setFresh(row.id)
    onChange(addChild(content, parentId, row))
  }
  const extenders = (
    <>
      <ExtendButton
        side="start"
        unit={before.unit}
        inside={expanded}
        disabled={!fitsRange(before.day, end)}
        onClick={() => onChange({ ...content, start: formatDay(before.day) })}
      />
      <ExtendButton
        side="end"
        unit={after.unit}
        inside={expanded}
        disabled={!fitsRange(start, after.day)}
        onClick={() => onChange({ ...content, end: formatDay(after.day) })}
      />
    </>
  )
  // Expanded, the headers and the title column stay in view while the plan scrolls under them.
  const stickTop = planning.enabled ? FILTER_BAR : 0
  const stuck = expanded ? 'sticky z-20' : undefined
  // Only rows in view count as selected: a filter, a fold or someone else's delete drops the rest.
  const selection = new Set(visible.filter((t) => rowsPicked.has(t.row.id)).map((t) => t.row.id))
  const pickRows = (ids: ReadonlySet<string>) => {
    if (ids.size === 0) anchor.current = null
    else window.dispatchEvent(new CustomEvent(PICKED, { detail: token }))
    setRowsPicked(ids)
  }
  // Rows go to another Gantt on this board as they are, dates included (spec 067).
  const moveTo = (ids: string[], to: string, place: Place) => {
    const target = host.siblings(id).find((other) => other.id === to)
    const parsed = target && ganttSchema.safeParse(target.content)
    if (!target || !parsed?.success) return
    const mine = latest.current
    const out = moveAcross(mine, parsed.data, ids, place, newId)
    if (!out) return
    const name = `"${target.title}"`
    if ('refused' in out) {
      const why = {
        planned: `${out.key ? keyInText(out.source, out.key) : 'A task'} is already in ${name}, and a Gantt plans a task once.`,
        rows: `${name} would hold more than ${MAX_ROWS} rows.`,
        deep: 'The rows would be nested deeper than 5 levels.',
        links: `${name} would hold too many dependency lines.`,
      }[out.refused]
      return void toast('Nothing moved', { description: why })
    }
    const from = fitLeaves(syncDone(out.from))
    const there = fitLeaves(syncDone(out.to))
    if (overFull(parsed.data, there)) return
    pickRows(new Set())
    host.writeContents({ [id]: from, [to]: there })
    const moved = new Set(out.ids)
    const drawn = followTracker(there, taskOf)
    const count = (rows: { row: Row }[]) => rows.filter((t) => moved.has(t.row.id)).length
    const shown = shownRows(drawn, planning, taskOf)
    const hidden = count(shownRows(withFilters(drawn, {}), planning, taskOf)) - count(shown)
    const past = count(shown.slice(BOARD_ROWS)) > 0
    const { start: first, end: last } = range(there)
    const outside = there.rows.some(
      (r) => moved.has(r.id) && (parseDay(r.end) < first || parseDay(r.start) > last),
    )
    const gone = out.unlinked
    toast(`Moved ${moved.size === 1 ? '1 row' : `${moved.size} rows`} to ${name}`, {
      description:
        [
          gone > 0 &&
            `${gone} ${gone === 1 ? 'line' : 'lines'} to rows left here ${gone === 1 ? 'is' : 'are'} gone.`,
          hidden > 0 && `A filter there hides ${hidden === 1 ? 'one' : hidden} of them.`,
          past && 'Expand that Gantt to see them all.',
          outside && 'It already covers three years, so some dates are out of its view.',
        ]
          .filter(Boolean)
          .join(' ') || undefined,
      action: {
        label: 'Undo',
        onClick: () => {
          const now = (own: string, of: string) =>
            ganttSchema.safeParse(host.siblings(own).find((other) => other.id === of)?.content).data
          const [here, away] = [now(to, id), now(id, to)]
          // Someone changed a plan since: putting both back whole would take their change along.
          if (!here || !away || !sameWork(here, from) || !sameWork(away, there))
            return void toast('The plans changed since', {
              description: 'Move the rows back from their menu: that keeps the changes.',
            })
          host.writeContents({ [id]: mine, [to]: target.content })
        },
      },
    })
  }
  const rowDrag = useRowDrag({
    id,
    store,
    rowsEl,
    ghostEl,
    rows: content.rows,
    visible: capped,
    rowHeight: height,
    expanded,
    edgeTop: stickTop + HEADER,
    onDrop: (ids, aboveId, depth) => {
      pickRows(new Set(ids))
      // On a sorted screen the row above is not the plan's: the drop would land elsewhere.
      if (sorted) return sayNoMove()
      onChange(moveRows(content, ids, aboveId, depth))
    },
    onEject: (ids, screen) => {
      pickRows(new Set())
      eject(ids, screen)
    },
    onCross: (ids, to, { aboveId, depth, end }) => moveTo(ids, to, end ? null : { aboveId, depth }),
    onClick: (id, event) => {
      const order = visible.map((t) => t.row.id)
      const toggle = event.metaKey || event.ctrlKey
      const next = select(selection, anchor.current, id, order, { shift: event.shiftKey, toggle })
      pickRows(next.selected)
      anchor.current = next.anchor
    },
    onSelect: pickRows,
  })
  // Rows dragged out of another Gantt open a gap here, as this one's own would.
  const visiting = useRef<DropPeer['hover']>(() => null)
  useEffect(() => {
    visiting.current = (visit) => {
      const rows = rowsEl.current?.getBoundingClientRect()
      if (!visit || !rows) {
        store.set(null, null)
        return null
      }
      const zoom = getZoom()
      const lands = dropTarget({
        rest: capped,
        ghostTop: (visit.ghost.y - rows.top) / zoom,
        rowHeight: height,
        dx: (visit.ghost.x - rows.left) / zoom,
        startDepth: visit.startDepth,
        deepest: visit.deepest,
      })
      // A sorted screen is not the plan's order, so there the rows go to the end of the plan.
      const target = sorted
        ? {
            ...lands,
            slot: capped.length,
            aboveId: null,
            depth: 0,
            parentId: null,
            fits: true,
            end: true,
          }
        : lands
      // This plan gives up no rows, so a tall gap would push the last ones out of the block.
      const card = rootEl.current?.getBoundingClientRect()
      const room = card ? Math.floor((card.bottom - rows.bottom) / zoom / height) : 0
      const gap = Math.max(1, Math.min(visit.count, VISIT_GAP, room)) * height
      store.set(
        {
          shift: new Map(capped.map(({ row }, i) => [row.id, i >= target.slot ? gap : 0])),
          hidden: new Set(),
          parentId: target.fits ? target.parentId : null,
          animate: !reducedMotion(),
          placeholder: {
            top: target.slot * height,
            height: gap,
            depth: target.depth,
            fits: target.fits,
          },
        },
        null,
      )
      return target
    }
  })
  useEffect(() => {
    if (expanded || asleep || readOnly) return
    return joinPeers(id, {
      box: () => rootEl.current?.closest('.react-flow__node')?.getBoundingClientRect(),
      hover: (visit) => visiting.current(visit),
    })
  }, [id, expanded, asleep, readOnly])
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const actionsOf = (rowId: string): RowActions | null => {
    const at = visible.find((t) => t.row.id === rowId)
    if (!at) return null
    const { row, depth, hasChildren } = at
    const ids = rowsFor(rowId)
    const many = ids.length > 1
    const copy = many ? null : duplicateBranch(content, rowId, newId)
    const done = leafDone(row, taskOf(row))
    const follow = Boolean(row.follow)
    return {
      count: ids.length,
      onIndent: () => (sorted ? sayNoMove() : onChange(indentAll(content, ids))),
      onOutdent:
        many || depth > 0
          ? () => (sorted ? sayNoMove() : onChange(outdentAll(content, ids)))
          : undefined,
      targets: host.siblings(id).map(({ id: other, title, content: plan }) => ({
        id: other,
        title,
        // Read as is: a whole check of every plan on each change of the board is too much here.
        rows: (plan as { rows?: unknown[] } | null)?.rows?.length ?? 0,
      })),
      onMove: (to) => moveTo(ids, to, null),
      onRemove: () => {
        if (selection.has(rowId)) pickRows(new Set())
        onChange(ids.reduce((next, one) => removeBranch(next, one), content))
      },
      ...(!many && {
        url: taskOf(row)?.url || undefined,
        onAddChild: () => addChildRow(rowId),
        onBring: bringFor(taskOf(row)),
        follow:
          row.key && !hasChildren && !row.stages?.length
            ? { on: follow, toggle: () => setFollow([rowId], !follow) }
            : undefined,
        done:
          !row.key && !hasChildren
            ? { on: done, toggle: () => onChange(tickRow(content, rowId, !done)) }
            : undefined,
        onDuplicate:
          copy === null
            ? undefined
            : () => (copy.rows.length > MAX_ROWS ? void sayFull() : void onChange(copy)),
      }),
    }
  }
  // Expanded, only the rows in view are drawn. The row being pressed and the one holding focus
  // stay drawn, or a drag would lose its pointer and a field its text.
  const [pins, setPins] = useState<{ press?: string; focus?: string }>({})
  const rowAt = (clientY: number) => {
    const top = rowsEl.current?.getBoundingClientRect().top
    if (top === undefined) return undefined
    return capped[Math.floor((clientY - top) / (height * getZoom()))]?.row.id
  }
  const pin = (kind: 'press' | 'focus', id: string | undefined) => {
    if (expanded && id !== pins[kind]) setPins((now) => ({ ...now, [kind]: id }))
  }
  // A press pin lasts until the button comes up: scrolled away later, the row may go.
  const pressing = pins.press !== undefined
  useEffect(() => {
    if (!pressing) return
    const up = () => setPins(({ press: _gone, ...rest }) => rest)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [pressing])
  const pinned = [pins.press, pins.focus].flatMap((id) => {
    const at = id === undefined ? -1 : capped.findIndex((t) => t.row.id === id)
    return at < 0 ? [] : [at]
  })
  const view = useRowView(rowsEl, expanded, height)
  const rowKey = (item: (typeof capped)[number]) => item.row.id
  const cappedRows = capped.map(({ row }) => row)
  const expandModule = useContext(ExpandModuleContext)
  // A row's own buttons act on the whole selection when the row is in it.
  const rowsFor = (id: string) => (selection.has(id) ? [...selection] : [id])
  const menuActions = menu && !readOnly ? actionsOf(menu.id) : null
  // Its row went away under it: the menu must not come back with the row.
  const lostRow = menu !== null && menuActions === null
  useEffect(() => {
    if (lostRow) setMenu(null)
  }, [lostRow])
  const lassoFrom = (event: PointerEvent, id?: string) =>
    rowDrag.lasso(
      event,
      event.shiftKey || event.metaKey || event.ctrlKey ? selection : new Set(),
      id,
    )
  // Esc clears the selection and Delete removes its rows, before the board or the expanded view
  // hears either: the module itself is never deleted from here.
  const keys = useRef<(event: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    keys.current = (event) => {
      if (!ownsKey(event, rootEl.current)) return
      if (event.key === 'Escape' && !rowDrag.busy() && !draft.current) {
        event.preventDefault()
        event.stopPropagation()
        pickRows(new Set())
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        event.stopPropagation()
        pickRows(new Set())
        onChange([...selection].reduce((next, id) => removeBranch(next, id), content))
      }
    }
  })
  // Rows that leave the view leave the selection for good: folding a parent and opening it again
  // must not pick its children again without a new click.
  const shownKey = visible.map((t) => t.row.id).join(' ')
  useEffect(() => {
    const shown = new Set(shownKey.split(' '))
    if (anchor.current !== null && !shown.has(anchor.current)) anchor.current = null
    setRowsPicked((current) =>
      [...current].every((id) => shown.has(id))
        ? current
        : new Set([...current].filter((id) => shown.has(id))),
    )
  }, [shownKey])
  const anyPicked = selection.size > 0
  useEffect(() => {
    if (!anyPicked) return
    const listen = (event: KeyboardEvent) => keys.current(event)
    window.addEventListener('keydown', listen, true)
    return () => window.removeEventListener('keydown', listen, true)
  }, [anyPicked])
  // Another Gantt, or this one expanded over the board, picked rows: this selection ends.
  useEffect(() => {
    const other = (event: Event) => {
      if ((event as CustomEvent).detail !== token) setRowsPicked(new Set())
    }
    window.addEventListener(PICKED, other)
    return () => window.removeEventListener(PICKED, other)
  }, [token])
  // Selecting something else on the board ends the selection.
  const wasSelected = useRef(selected)
  useEffect(() => {
    if (wasSelected.current && !selected) setRowsPicked(new Set())
    wasSelected.current = selected
  }, [selected])
  const labelOf = (row: Row) =>
    row.key ? `${keyOf(row, taskOf(row))} ${taskOf(row)?.summary ?? ''}` : row.title || 'Untitled'

  return (
    <DragStoreContext.Provider value={store}>
      <div
        ref={rootEl}
        onPointerDownCapture={(event) => {
          if (pressed.current === null) pressed.current = event.pointerId
          dropped.current = false
          pin('press', rowAt(event.clientY))
        }}
        onFocusCapture={(event) => {
          // A field in a popover is drawn elsewhere; its row is found by the field it came from.
          if (!rootEl.current?.contains(event.target)) return
          const box = event.target.getBoundingClientRect()
          pin('focus', rowAt(box.top + box.height / 2))
        }}
        // A popover's keys bubble through React to the board's node, whose Esc deselects the Gantt
        // and whose arrows move it; they belong to the popover.
        onKeyDown={(event) => {
          if (!event.currentTarget.contains(event.target as Node)) event.stopPropagation()
        }}
        className={cn('flex flex-col text-ui', !expanded && 'h-full')}
        style={
          expanded
            ? { width: Math.max(width, left + axis.width), minHeight: viewHeight }
            : undefined
        }
      >
        {planning.enabled && (
          <div
            className={cn('shrink-0', expanded && 'bg-card sticky top-0 left-0 z-40')}
            style={expanded ? { width } : undefined}
          >
            <GanttFilters
              content={content}
              planning={planning}
              taskOf={taskOf}
              onChange={onChange}
            />
          </div>
        )}
        <div className="flex min-h-0 flex-1">
          <div className={cn('bg-panel flex shrink-0', sticks && 'sticky left-0 z-30')}>
            <div
              // nokey: with Shift held the board would take a press here, on the rows or the band
              // under them, for its own selection box.
              className="nokey relative flex shrink-0 flex-col border-r"
              style={{ width: labelWidth }}
              // The blank band under the rows starts a lasso too.
              onPointerDown={(event) => {
                if (event.target === event.currentTarget && !readOnly) lassoFrom(event)
              }}
              // Shift or Cmd here picks rows; the board must not take it as a click that drops
              // the Gantt from its own selection.
              // It still selects this Gantt, so a selection in another one ends.
              onClick={(event) => {
                // A clicked button or link gives focus back, so the board hears its keys again:
                // it ignores them while focus is inside nokey.
                const control = (event.target as Element).closest('button, a')
                if (control instanceof HTMLElement) control.blur()
                if (!event.shiftKey && !event.metaKey && !event.ctrlKey) return
                event.stopPropagation()
                if (!selected && !expanded) flowStore.getState().addSelectedNodes([id])
              }}
            >
              <ColumnResizer
                label="Resize the task column"
                width={labelWidth}
                min={LABEL_WIDTH.min}
                max={
                  expanded
                    ? Math.min(LABEL_WIDTH.max, width - LABEL_WIDTH.min)
                    : fitLabel({ ...content, labelWidth: LABEL_WIDTH.max }, planning.enabled, width)
                        .labelWidth
                }
                onWidth={(labelWidth) => drag((plan) => ({ ...plan, labelWidth }))}
              />
              <div
                className={cn(
                  'text-muted-foreground bg-panel flex shrink-0 items-center border-b px-3',
                  stuck,
                )}
                style={{ height: HEADER, top: stickTop }}
              >
                <span className="min-w-0 flex-1 truncate">
                  {formatRange(content.start, content.end)}
                </span>
                <TaskSort keys={sort} onSort={onSort} onClear={() => setSort([])} />
                {nested && (
                  <>
                    <FoldAll label="Expand all" onClick={() => fold(foldAll(content, false))}>
                      <ChevronsUpDown className="size-3.5" />
                    </FoldAll>
                    <FoldAll label="Collapse all" onClick={() => fold(foldAll(content, true))}>
                      <ChevronsDownUp className="size-3.5" />
                    </FoldAll>
                  </>
                )}
              </div>
              {lane > 0 && (
                <div
                  className="text-muted-foreground bg-muted shrink-0 border-b px-3 leading-8 font-medium"
                  style={{ height: lane }}
                >
                  Time off
                </div>
              )}
              <div
                ref={rowsEl}
                data-gantt-rows
                role="listbox"
                aria-label="Rows"
                aria-multiselectable
                className="relative"
              >
                <Windowed
                  view={view}
                  items={capped}
                  pinned={pinned}
                  height={height}
                  keyOf={rowKey}
                  render={({ row, depth, hasChildren }) => (
                    <Shift key={row.id} id={row.id} label selected={selection.has(row.id)}>
                      <GanttLabel
                        row={row}
                        depth={depth}
                        hasChildren={hasChildren}
                        height={height}
                        task={taskOf(row)}
                        url={taskOf(row)?.url}
                        fresh={row.id === fresh}
                        onTitle={(title) =>
                          onChange(updateRow(content, row.id, (r) => ({ ...r, title })))
                        }
                        onToggle={() =>
                          fold(
                            updateRow(content, row.id, (r) => ({ ...r, collapsed: !r.collapsed })),
                          )
                        }
                        onAddChild={() => addChildRow(row.id)}
                        onMenu={(at) => setMenu({ id: row.id, ...at })}
                        onPress={(event) => rowDrag.press(event, row.id, rowsFor(row.id))}
                        onLasso={(event) => lassoFrom(event, row.id)}
                        done={!hasChildren && leafDone(row, taskOf(row))}
                        onDone={
                          readOnly || row.key
                            ? undefined
                            : (done) => onChange(tickRow(content, row.id, done))
                        }
                        progress={
                          hasChildren
                            ? progress(content.rows, indexOf.get(row.id)!, taskOf)
                            : undefined
                        }
                        flags={
                          !planning.enabled
                            ? undefined
                            : hasChildren
                              ? branchFlags(content.rows, indexOf.get(row.id)!, taskOf)
                              : rowFlags(row, taskOf(row))
                        }
                      />
                    </Shift>
                  )}
                />
                <Placeholder />
                <LassoBox />
                <DragGhost ref={ghostEl} labelOf={labelOf} height={height} width={labelWidth} />
              </div>
              {more > 0 && (
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground shrink-0 px-3 text-left"
                  style={{ height }}
                  onClick={() => expandModule?.(id)}
                >
                  {more === 1 ? '1 more row' : `${more} more rows`} · Expand
                </button>
              )}
              {expanded && (
                // Blank rows under a long list, so a lasso has room to start below the last row;
                // presses fall through to the column, which starts it.
                <div
                  aria-hidden
                  className="pointer-events-none shrink-0"
                  style={{ height: height * 3 }}
                />
              )}
              <FadeForVisit
                className="mt-auto flex shrink-0 items-center gap-1 px-1"
                style={{ height: FOOTER }}
              >
                <Popover open={bring !== null}>
                  <PopoverAnchor asChild>
                    <div>
                      <GanttAdd
                        onFull={full ? sayFull : undefined}
                        onTasks={addTasks}
                        onPlain={(title) => {
                          didOnboarding('gantt_task')
                          onChange(addRows(content, [makeRow(content, { title })]))
                        }}
                      />
                    </div>
                  </PopoverAnchor>
                  {bring && (
                    <BringWindow
                      key={bring.id}
                      relations={bring.relations}
                      asked={bring.asked}
                      later={bring.later}
                      only={bring.only}
                      rules={content.bring}
                      inPlan={inPlan}
                      preview={(items) => {
                        const out = landBring(items)
                        return {
                          rows: out.added.length + out.moved.length,
                          lines: out.lines,
                          already: out.already,
                          left: out.deep + out.full,
                        }
                      }}
                      onBring={bringAlong}
                      onClose={() => setBring(null)}
                    />
                  )}
                </Popover>
              </FadeForVisit>
            </div>
            {planning.enabled && (
              <GanttColumns
                content={content}
                shown={shownColumns}
                hidden={hiddenColumns}
                onMore={expandModule ? () => expandModule(id) : undefined}
                rows={cappedRows}
                view={view}
                pinned={pinned}
                selected={selection}
                fields={planning.fields}
                taskOf={taskOf}
                rowHeight={height}
                lane={lane}
                stickTop={expanded ? stickTop : undefined}
                onChange={onChange}
                drag={drag}
                onRow={(next) => onChange(updateRow(content, next.id, () => next))}
                sort={sort}
                onSort={onSort}
              />
            )}
          </div>
          <div data-gantt-body className="relative min-w-0 flex-1">
            <div className={cn('border-b', stuck, expanded && 'bg-card')} style={{ top: stickTop }}>
              <HeaderRow cells={top} top />
              <HeaderRow cells={bottom} top={false} />
              {/* Expanded, the buttons ride in the header so they stay in view. */}
              {selected && expanded && extenders}
            </div>
            <div className="absolute inset-x-0 bottom-0" style={{ top: HEADER }}>
              {/* Under the week lines, so the Time off lane keeps the grid. */}
              {lane > 0 && (
                <div className="bg-muted absolute inset-x-0 top-0" style={{ height: lane }} />
              )}
              {bottom.map((cell) => (
                <div
                  key={cell.from}
                  className={cn(
                    'absolute inset-y-0 border-l border-border/60',
                    cell.weekend && 'bg-muted/60',
                  )}
                  style={{ left: cell.left, width: cell.width }}
                />
              ))}
              {daysOff.map((day) => (
                <div
                  key={day}
                  data-gantt-day-off
                  title="Day off"
                  className="bg-muted/60 absolute inset-y-0"
                  style={{ left: xOf(axis, day), width: axis.px }}
                />
              ))}
            </div>
            {/* After the grid: the lane is in the flow above the rows, the grid must not cover it. */}
            {lane > 0 && (
              <TimeOffLane items={away.items} height={lane} axis={axis} people={planning.people} />
            )}
            {now >= start && now <= end && (
              <div
                ref={todayLine}
                data-testid="gantt-today"
                title="Today"
                className="bg-primary pointer-events-none absolute bottom-0 z-10 w-px"
                style={{
                  left: xOf(axis, now) + (axis.working && isWeekend(now) ? 0 : axis.px / 2),
                  top: HEADER,
                }}
              />
            )}
            <Windowed
              view={view}
              items={capped}
              pinned={pinned}
              height={height}
              keyOf={rowKey}
              render={({ row, hasChildren }) => {
                const task = taskOf(row)
                // Rows with their own dates show the tracker's beside them where the two differ.
                const off = row.key && !follows(row, hasChildren) ? drift(task, barSpan(row)) : null
                const ghost = off && (
                  <DriftGhost
                    tracked={off}
                    axis={axis}
                    bar={bars.get(row.id)}
                    onSpread={
                      readOnly || hasChildren || !row.stages?.length
                        ? undefined
                        : () => {
                            const next = spreadStages(row, off.span, axis)
                            if (next) onChange(updateRow(content, row.id, () => next))
                          }
                    }
                    canSpread={spreadStages(row, off.span, axis) !== null}
                    parent={hasChildren}
                    onFollow={
                      readOnly || hasChildren || row.stages?.length
                        ? undefined
                        : () => setFollow([row.id], true)
                    }
                  />
                )
                return (
                  <Shift key={row.id} id={row.id} selected={selection.has(row.id)}>
                    <div
                      data-gantt-row={row.id}
                      onContextMenu={(event) => {
                        // A stage's popover is drawn elsewhere and keeps the browser's own menu.
                        if (readOnly || !event.currentTarget.contains(event.target as Node)) return
                        event.preventDefault()
                        event.stopPropagation()
                        setMenu({ id: row.id, x: event.clientX, y: event.clientY })
                      }}
                      className="group/row relative border-b border-border/60"
                      style={{ height }}
                    >
                      {planning.enabled && !hasChildren ? (
                        <GanttStages
                          row={row}
                          axis={axis}
                          types={planning.types}
                          people={planning.people}
                          assignees={assignees}
                          below={content.people === 'below'}
                          label={stagesLabel(row, taskOf(row))}
                          done={leafDone(row, task)}
                          onCommit={(next) =>
                            onChange(
                              updateRow(latest.current, row.id, (now) =>
                                replayStages(row, now, next),
                              ),
                            )
                          }
                          {...trackerNotes(row, hasChildren, task, off)}
                          onRow={(next) =>
                            // Replayed on the row as it is then: what others changed meanwhile stays.
                            drag((plan) =>
                              updateRow(plan, row.id, (now) => replayStages(row, now, next)),
                            )
                          }
                        />
                      ) : (
                        <GanttBar
                          span={barSpan(row)}
                          summary={hasChildren}
                          axis={axis}
                          label={
                            row.key
                              ? `${keyOf(row, taskOf(row))} ${taskOf(row)?.summary ?? ''}`
                              : row.title
                          }
                          task={task}
                          done={!hasChildren && leafDone(row, task)}
                          {...trackerNotes(row, hasChildren, task, off)}
                          onSpan={(next) =>
                            hasChildren
                              ? onParentSpan(row, next)
                              : drag((plan) => updateRow(plan, row.id, (r) => fitStages(r, next)))
                          }
                        />
                      )}
                      {ghost}
                      {bars.has(row.id) && (
                        <ConnectHandle
                          bar={bars.get(row.id)!}
                          onWire={setWire}
                          onDrop={(target) => link(row.id, target)}
                        />
                      )}
                    </div>
                  </Shift>
                )
              }}
            />
            <FadeWhileDragging>
              <Links
                links={content.links}
                bars={bars}
                wire={wire}
                picked={selected ? picked : null}
                onPick={setPicked}
                rowHeight={height}
                onRemove={(id) => {
                  setPicked(null)
                  onChange(removeLink(content, id))
                }}
              />
            </FadeWhileDragging>
            {content.milestones.map((milestone) => (
              <Milestone
                key={milestone.id}
                milestone={milestone}
                axis={axis}
                onChange={(change) => drag((plan) => updateMilestone(plan, milestone.id, change))}
                onRemove={() => onChange(removeMilestone(content, milestone.id))}
              />
            ))}
            {visible.length === 0 && (
              <p
                className="text-muted-foreground pointer-events-none relative px-3 leading-8"
                style={{ height: ROW_HEIGHT }}
              >
                {filtered && content.rows.length > 0
                  ? 'No tasks match these filters.'
                  : 'Drop cards here, or add a task or a row.'}
              </p>
            )}
            {selected && !expanded && extenders}
          </div>
        </div>
        {menu && menuActions && (
          <RowMenu at={menu} actions={menuActions} onClose={() => setMenu(null)} />
        )}
      </div>
    </DragStoreContext.Provider>
  )
}

/**
 * Whether a key belongs to this Gantt's selection: not typed into a field, not already handled,
 * and pressed with focus on nothing or inside this Gantt, never over an open view of another one.
 */
function ownsKey(event: KeyboardEvent, root: HTMLElement | null) {
  const target = event.target as HTMLElement | null
  if (!root || event.defaultPrevented) return false
  if (target?.isContentEditable || target?.closest?.('input, textarea, select')) return false
  const open = document.querySelector('[data-module-expanded]')
  if (open && !open.contains(root)) return false
  const scope = root.closest('[data-module-expanded]') ?? root.closest('.react-flow__node') ?? root
  // A key sent to something outside, even after focus left it (a pointer user's key blurs a button).
  if (target instanceof Node && target !== document.body && !scope.contains(target)) return false
  const active = document.activeElement
  return !active || active === document.body || scope.contains(active)
}

/** How a bar's dates relate to the tracker's, for its look and its tooltip. */
function trackerNotes(row: Row, parent: boolean, task: Task | undefined, off: Tracked | null) {
  if (off) return { notes: [`Tracker: ${trackerDates(off)}`] }
  if (!follows(row, parent) || task?.state !== 'ok') return {}
  const tracked = trackerSpan(task)
  if (!tracked) return { notes: ['The tracker has no dates for this task'] }
  const guess = {
    start: 'Start is a guess: the tracker has only a due date',
    end: 'End is a guess: the tracker has only a start date',
  }
  return {
    guess: tracked.guess,
    notes: [tracked.guess ? guess[tracked.guess] : 'Dates from the tracker'],
  }
}

// A little taller than a bar, so its dashes show around one it overlaps.
const GHOST = 'absolute top-[4px] h-[26px] rounded-[5px]'
// The frame's press area: most of the row's height, so the strips above and below a bar are
// easy to hit.
const HIT_TOP = 1
const HIT_HEIGHT = 32
const HIT = 'absolute top-[1px] h-[32px] rounded-[5px]'
// Where a bar or a stage sits in its row; it keeps its own presses.
const BAR_TOP = 6
const BAR_HEIGHT = 22

/** The frame's area less the bar, so the bar and its stages keep every press of their own. */
function aroundBar(width: number, left: number, bar?: { left: number; right: number }) {
  if (!bar) return undefined
  const from = Math.min(Math.max(bar.left - left, 0), width)
  const to = Math.min(Math.max(bar.right - left, 0), width)
  const top = BAR_TOP - HIT_TOP
  const bottom = top + BAR_HEIGHT
  const h = HIT_HEIGHT
  return `polygon(evenodd, 0 0, ${width}px 0, ${width}px ${h}px, 0 ${h}px, 0 0, ${from}px ${top}px, ${from}px ${bottom}px, ${to}px ${bottom}px, ${to}px ${top}px, ${from}px ${top}px)`
}

function ghostBox(tracked: Tracked, axis: Axis) {
  const box = barBox(tracked.span, axis)
  return box && { left: box.left - 2, width: Math.max(box.width, 4) + 4 }
}

/**
 * Where the tracker has the task: a dashed frame over the row, never in the bar's way. The
 * frame around and beyond the bar opens the tracker's dates and a way to follow them; it lies
 * over the row, so Planning's stage drawing does not hide it.
 */
function DriftGhost({
  tracked,
  axis,
  bar,
  onFollow,
  onSpread,
  canSpread,
  parent,
}: {
  tracked: Tracked
  axis: Axis
  bar?: { left: number; right: number }
  onFollow?: () => void
  /** Puts the row's stages into the tracker's dates, in equal shares. */
  onSpread?: () => void
  canSpread: boolean
  /** A parent spans its children; a viewer who cannot edit just reads the dates. */
  parent: boolean
}) {
  const [hovered, setHovered] = useState(false)
  const [open, setOpen] = useState(false)
  const box = ghostBox(tracked, axis)
  if (!box) return null
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Tracker dates: ${trackerDates(tracked)}`}
            className={cn(HIT, 'z-[1] cursor-pointer')}
            style={{ ...box, clipPath: aroundBar(box.width, box.left, bar) }}
            onPointerEnter={() => setHovered(true)}
            onPointerLeave={() => setHovered(false)}
          />
        </PopoverTrigger>
        <PopoverContent side="top" className="flex w-auto max-w-64 flex-col gap-2 p-3 text-ui">
          <p>
            <span className="text-muted-foreground">In the tracker: </span>
            {trackerDates(tracked)}
          </p>
          {onFollow ? (
            <Button size="sm" variant="outline" onClick={onFollow}>
              Follow tracker dates
            </Button>
          ) : onSpread ? (
            <>
              <Button
                size="sm"
                variant="outline"
                disabled={!canSpread}
                onClick={() => {
                  onSpread()
                  setOpen(false)
                }}
              >
                Fit stages to tracker dates
              </Button>
              <p className="text-muted-foreground text-caption">
                {canSpread
                  ? 'Stages share the dates equally, then adjust them as you need.'
                  : 'The tracker dates have fewer days than the row has stages.'}
              </p>
            </>
          ) : (
            parent && (
              <p className="text-muted-foreground text-caption">
                Rows with children keep their own dates.
              </p>
            )
          )}
        </PopoverContent>
      </Popover>
      {/* The whole frame lights up, over the bar too, wherever the pointer found it. */}
      <span
        aria-hidden
        data-tracker-dates
        className={cn(
          GHOST,
          'border-warning pointer-events-none z-[1] border-[1.5px] border-dashed',
          (hovered || open) && 'bg-warning/15',
          tracked.guess === 'start' && 'border-l-0',
          tracked.guess === 'end' && 'border-r-0',
        )}
        style={box}
      />
    </>
  )
}

/** Grip on the label column's right border: drag to show more or less of the titles. */
function ExtendButton({
  side,
  unit,
  inside,
  disabled,
  onClick,
}: {
  side: 'start' | 'end'
  /** What a click adds, such as "month". */
  unit: string
  /** Within the timeline's edges rather than across them. */
  inside: boolean
  disabled: boolean
  onClick: () => void
}) {
  const label = `Add a ${unit} ${side === 'start' ? 'before' : 'after'}`
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label={label}
      title={disabled ? 'The range is limited to 3 years' : label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'nodrag nopan absolute top-1/2 size-6 -translate-y-1/2 rounded-full shadow-raised',
        side === 'start' ? (inside ? 'left-1' : '-left-3') : inside ? 'right-1' : '-right-3',
      )}
    >
      <Plus className="size-3.5" />
    </Button>
  )
}

function FoldAll({
  label,
  onClick,
  children,
}: {
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="nodrag text-muted-foreground pointer-events-auto size-6 shrink-0"
    >
      {children}
    </Button>
  )
}

function stagesLabel(row: Row, task: Task | undefined) {
  return task?.state === 'ok'
    ? `${keyOf(row, task)} ${task.summary} · ${task.status_name}`
    : keyOf(row, task) || row.title
}

/** The key as the label column shows it: a GitHub task without its owner. */
function keyOf(row: Row, task: Task | undefined) {
  return row.key ? shortKey(task?.source ?? row.source, row.key, task?.type_name) : ''
}

function formatRange(start: string, end: string) {
  const fmt = (iso: string, year: boolean) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      ...(year && { year: 'numeric' }),
      timeZone: 'UTC',
    })
  const sameYear = start.slice(0, 4) === end.slice(0, 4)
  return `${fmt(start, !sameYear)} – ${fmt(end, true)}`
}

/** Scale, range dates and milestones in the selection bar; Planning options behind "More". */
export function GanttControls({ content, onChange, side }: ModuleControlsProps<GanttContent>) {
  const planning = usePlanning()
  const current = SCALES.find((s) => s.scale === content.scale) ?? SCALES[1]
  const rules = ruleNames(content.bring ?? {})
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost" aria-label={`Scale: ${current.label}`}>
            {current.label}
            <ChevronDown className="size-3.5" strokeWidth={1.75} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side={side} align="start">
          <DropdownMenuRadioGroup
            value={content.scale}
            onValueChange={(scale) => onChange({ ...content, scale: scale as Scale })}
          >
            {SCALES.map(({ scale, label }) => (
              <DropdownMenuRadioItem key={scale} value={scale}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <RangePopover content={content} onChange={onChange} side={side} />
      <Button
        size="sm"
        variant="ghost"
        disabled={content.milestones.length >= MAX_MILESTONES}
        title="Add a milestone in the middle of the range; drag it to its date"
        onClick={() => {
          const { start, end } = range(content)
          onChange(addMilestone(content, Math.floor((start + end) / 2)))
        }}
      >
        <Diamond className="size-4" strokeWidth={1.75} />
        Milestone
      </Button>
      {(planning.enabled || content.bring) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Gantt options" title="Gantt options">
              <SlidersHorizontal className="size-4" strokeWidth={1.75} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side={side} align="end" className="w-64">
            <MenuPages
              kit={{ Item: DropdownMenuItem, Separator: DropdownMenuSeparator }}
              pages={Object.fromEntries(
                rules.map(({ id, name }) => [
                  name,
                  <BringRule
                    key={id}
                    rule={content.bring![id]}
                    onChange={(rule) => onChange(withRules(content, { [id]: rule }))}
                  />,
                ]),
              )}
            >
              {(more) => (
                <>
                  {planning.enabled && (
                    <>
                      <DropdownMenuLabel className="text-muted-foreground text-caption font-normal">
                        Names of people
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={content.people ?? 'inline'}
                        onValueChange={(where) => {
                          const { people: _people, ...rest } = content
                          onChange(where === 'below' ? { ...content, people: 'below' } : rest)
                        }}
                      >
                        <DropdownMenuRadioItem value="inline">
                          After the stage type
                        </DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="below">
                          Under each stage
                        </DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuCheckboxItem
                        checked={Boolean(content.workingDays)}
                        onCheckedChange={(on) => {
                          const { workingDays: _working, ...rest } = content
                          onChange(on ? { ...content, workingDays: true } : rest)
                        }}
                      >
                        Working days only
                      </DropdownMenuCheckboxItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => openSettings('planning')}>
                        <Users className="size-4" strokeWidth={1.75} />
                        Planning settings…
                      </DropdownMenuItem>
                    </>
                  )}
                  {rules.length > 0 && (
                    <>
                      {planning.enabled && <DropdownMenuSeparator />}
                      <DropdownMenuLabel className="text-muted-foreground text-caption font-normal">
                        Bring along
                      </DropdownMenuLabel>
                      {rules.map(({ id, name }) => (
                        <Fragment key={id}>{more(name)}</Fragment>
                      ))}
                    </>
                  )}
                </>
              )}
            </MenuPages>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  )
}

type Rules = NonNullable<GanttContent['bring']>

/** "With every Epic", for each task type the plan has a bring-along rule for (spec 059). */
function ruleNames(rules: Rules) {
  const typeOf = (id: string) => id.slice(id.indexOf(':') + 1)
  return Object.keys(rules).map((id) => {
    const type = typeOf(id)
    const name = `With every ${type.charAt(0).toUpperCase()}${type.slice(1)}`
    // Two trackers may both have epics: then the tracker is named too.
    const shared = Object.keys(rules).filter((other) => typeOf(other) === type).length > 1
    return { id, name: shared ? `${name} (${id.slice(0, id.indexOf(':'))})` : name }
  })
}

/** What one task type brings along, to change or drop. */
function BringRule({ rule, onChange }: { rule: Rule; onChange: (rule: Rule | null) => void }) {
  const set = (change: Partial<Rule>) => onChange({ ...rule, ...change })
  const group = (gid: string, change: { on?: boolean; line?: boolean }) =>
    set({ groups: rule.groups.map((g) => (g.id === gid ? { ...g, ...change } : g)) })
  const stay = (event: Event) => event.preventDefault()
  return (
    <>
      {rule.groups.map((g) => (
        <DropdownMenuCheckboxItem
          key={g.id}
          checked={g.on}
          onSelect={stay}
          onCheckedChange={(on) => group(g.id, { on })}
        >
          {g.label}
        </DropdownMenuCheckboxItem>
      ))}
      {rule.groups
        .filter((g) => g.on && g.id.startsWith('link'))
        .map((g) => (
          <DropdownMenuCheckboxItem
            key={`line-${g.id}`}
            checked={Boolean(g.line)}
            onSelect={stay}
            onCheckedChange={(line) => group(g.id, { line })}
          >
            {g.label}: as dependency lines
          </DropdownMenuCheckboxItem>
        ))}
      <DropdownMenuCheckboxItem
        checked={Boolean(rule.deeper)}
        onSelect={stay}
        onCheckedChange={(deeper) => set({ deeper })}
      >
        And what is under them too
      </DropdownMenuCheckboxItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => onChange(null)}>Stop bringing along</DropdownMenuItem>
    </>
  )
}

function RangePopover({ content, onChange, side }: ModuleControlsProps<GanttContent>) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState({ start: content.start, end: content.end })
  const valid =
    Boolean(draft.start && draft.end) && fitsRange(parseDay(draft.start), parseDay(draft.end))
  const tasks = useContext(TasksContext)
  // From the dates the view draws: a row that follows its tracker shows the tracker's.
  const drawn = fitToPlan(
    followTracker(content, (row) => {
      const task = rowTask(row)
      return task && tasks[taskRef(task)]
    }),
  )
  const fitted = drawn && { ...content, start: drawn.start, end: drawn.end, scale: drawn.scale }

  // Two dates that make a range apply at once, as "Fit to the plan" does; Enter only closes.
  const pick = (next: { start: string; end: string }) => {
    setDraft(next)
    if (next.start && next.end && fitsRange(parseDay(next.start), parseDay(next.end)))
      onChange({ ...content, ...next })
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (valid) setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft({ start: content.start, end: content.end })
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant={open ? 'secondary' : 'ghost'} aria-label="Dates">
          <CalendarRange className="size-4" strokeWidth={1.75} />
          Dates
        </Button>
      </PopoverTrigger>
      <PopoverContent side={side} className="w-66 p-3">
        <form onSubmit={submit} className="flex flex-col gap-2">
          <DayFields value={draft} onChange={pick} />
          {/* Enter needs a button to press. */}
          <input type="submit" hidden />
          {!valid && (
            <p role="alert" className="text-destructive text-ui">
              The end must be after the start, at most 3 years apart.
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={!fitted}
            title="Dates and scale that show every bar and milestone"
            onClick={() => {
              if (!fitted) return
              onChange(fitted)
              setDraft({ start: fitted.start, end: fitted.end })
            }}
          >
            Fit to the plan
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

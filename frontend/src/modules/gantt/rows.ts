import { keyInText } from '@/sources/registry'
import type { XYPosition } from '@xyflow/react'
import type { Task } from '@/api/tasks'
import { taskRef, type TaskLink } from '@/canvas/tasks-context'
import { columnsMinWidth, columnsWidth, MIN_TIMELINE } from '@/modules/gantt/fields'
import { FILTER_BAR, shownRows } from '@/modules/gantt/filters'
import { followTracker } from '@/modules/gantt/follow'
import { DEFAULT_LABEL, type GanttContent } from '@/modules/gantt/schema'
import {
  dayAt,
  fitsRange,
  formatDay,
  makeAxis,
  newSpan,
  parseDay,
  type Scale,
  type Span,
} from '@/modules/gantt/timeline'
import { laneHeight, timeOffLane } from '@/modules/gantt/timeoff'
import { overFull } from '@/modules/gantt/size'
import { insertRow } from '@/modules/gantt/tree'
import type { PlanningState } from '@/planning/context'
import { newId } from '@/lib/id'

export type Row = GanttContent['rows'][number]

/** A row in a text without its task at hand. */
export function rowName(row: Row) {
  return row.title || (row.key ? keyInText(row.source, row.key) : 'row')
}

export const LABEL_WIDTH = { min: 120, max: 480 }
const ROOMY_LABEL = 320
const ROOMY_FROM = 960
export const HEADER_ROW = 24
export const HEADER = HEADER_ROW * 2
export const ROW_HEIGHT = 34
// Names in a line under each stage, like the spreadsheet the plan came from.
export const ROW_HEIGHT_BELOW = 50
export const FOOTER = 40
// Mirrors MAX_ROWS in backend/app/domain/modules/gantt.py.
export const MAX_ROWS = 1000
/** Rows a Gantt draws on the board; the expanded view shows the rest (spec 063). */
export const BOARD_ROWS = 200

export function range(content: GanttContent): Span {
  return { start: parseDay(content.start), end: parseDay(content.end) }
}

/** The plan as drawn in a board Gantt `width` wide: a wide title column gives way so the
 * timeline keeps its minimum; the stored width comes back when there is room. */
export function fitLabel(content: GanttContent, planning: boolean, width?: number) {
  if (width === undefined) return content
  const room = width - MIN_TIMELINE - columnsMinWidth(content, planning)
  const labelWidth = Math.max(LABEL_WIDTH.min, Math.min(content.labelWidth, room))
  return labelWidth === content.labelWidth ? content : { ...content, labelWidth }
}

/** The plan as drawn in the expanded view: there is room for whole titles, so a column nobody
 * has resized opens wide. A width someone chose stays, and the stored one never changes here. */
export function roomyLabel(content: GanttContent, width: number): GanttContent {
  if (content.labelWidth !== DEFAULT_LABEL || width < ROOMY_FROM) return content
  return { ...content, labelWidth: ROOMY_LABEL }
}

/** Where the timeline starts: after the titles and, with Planning on, the field columns;
 * given the board width, only what fits it. */
export function timelineLeft(content: GanttContent, planning: boolean, width?: number) {
  const fitted = fitLabel(content, planning, width)
  return fitted.labelWidth + columnsWidth(fitted, planning, width)
}

/** Expanded, the titles and columns stay put while the timeline scrolls, unless they would
 * leave it less than its minimum: then they scroll away with it. */
export function panelSticks(content: GanttContent, planning: boolean, width: number) {
  return timelineLeft(roomyLabel(content, width), planning) + MIN_TIMELINE <= width
}

// Expanded, a day column keeps at least this width so the header labels fit; the rest scrolls.
export const EXPANDED_PX: Record<Scale, number> = { day: 40, week: 14, month: 4, quarter: 1.5 }

/** Working days only is a Planning option; with Planning off every day is shown. */
export function axisOf(
  content: GanttContent,
  width: number,
  planning: PlanningState,
  expanded = false,
) {
  const working = planning.enabled && Boolean(content.workingDays)
  const left = expanded
    ? timelineLeft(roomyLabel(content, width), planning.enabled)
    : timelineLeft(content, planning.enabled, width)
  const timeline = Math.max(width - left, 1)
  const axis = makeAxis(range(content), timeline, working, planning.daysOff)
  const px = EXPANDED_PX[content.scale]
  if (!expanded || axis.px >= px) return axis
  return makeAxis(range(content), (timeline / axis.px) * px, working, planning.daysOff)
}

export function rowHeight(content: GanttContent, planning: boolean) {
  return planning && content.people === 'below' ? ROW_HEIGHT_BELOW : ROW_HEIGHT
}

/** Where the first row starts: under the filters, the header and the Time off lane if shown. */
export function rowsTop(content: GanttContent, planning: PlanningState) {
  const filters = planning.enabled ? FILTER_BAR : 0
  return filters + HEADER + laneHeight(timeOffLane(content, planning, range(content)).lanes)
}

/** Body height that shows every row on screen, keeping one empty row as a drop target. */
export function bodyHeight(content: GanttContent, planning: PlanningState) {
  const shown = shownRows(content, planning).length
  // Past BOARD_ROWS one more row says how many the expanded view adds.
  const rows = Math.max(Math.min(shown, BOARD_ROWS) + (shown > BOARD_ROWS ? 1 : 0), 1)
  return rowsTop(content, planning) + rows * rowHeight(content, planning.enabled) + FOOTER
}

export function spanOf(row: Row): Span {
  return { start: parseDay(row.start), end: parseDay(row.end) }
}

export function withSpan(row: Row, span: Span): Row {
  return { ...row, start: formatDay(span.start), end: formatDay(span.end) }
}

/** The task a row plans; undefined for a plain row. */
export function rowTask(row: Row): TaskLink | undefined {
  if (!row.key) return undefined
  return { key: row.key, ...(row.source && { source: row.source }) }
}

// A row saved before trackers could be mixed names none and stands for the instance's own,
// so it counts as planned whichever tracker the same key comes with.
function planned(content: GanttContent, task: TaskLink) {
  return content.rows.some(
    (r) => r.key === task.key && (!r.source || !task.source || r.source === task.source),
  )
}

/** A row planned from a task follows the tracker's dates from the start. */
export function makeRow(
  content: GanttContent,
  fields: { key?: string; source?: string; title?: string },
  at?: number,
) {
  const span = newSpan(range(content), at)
  const follow = fields.key ? { follow: true } : {}
  return withSpan({ id: newId(), title: '', ...fields, ...follow, start: '', end: '' }, span)
}

/** Adds rows at the end, skipping tasks already planned here, up to the row limit. */
export function addRows(content: GanttContent, rows: Row[]): GanttContent {
  let next = content
  for (const row of rows) {
    const task = rowTask(row)
    // Checked against the rows added so far, so one task is not added twice in one go.
    if (!task || !planned(next, task)) next = { ...next, rows: [...next.rows, row] }
  }
  return { ...next, rows: next.rows.slice(0, MAX_ROWS) }
}

/** The plan with one row changed; the same plan when that row is gone. */
export function updateRow(content: GanttContent, id: string, change: (row: Row) => Row) {
  if (!content.rows.some((r) => r.id === id)) return content
  return { ...content, rows: content.rows.map((r) => (r.id === id ? change(r) : r)) }
}

/** A card dropped on the body becomes a row at the drop day and between the rows it fell on. */
export function acceptCard(
  content: GanttContent,
  task: TaskLink,
  at: XYPosition,
  width: number,
  planning: PlanningState,
  tasks?: Record<string, Task>,
): GanttContent | null {
  if (content.rows.length >= MAX_ROWS || planned(content, task)) return null
  const left = timelineLeft(content, planning.enabled, width)
  const day = at.x >= left ? dayAt(at.x - left, axisOf(content, width, planning)) : undefined
  // Between the visible rows it fell on, next to the row above it; filters read the tasks as
  // the Gantt does, so the rows here are the rows on screen.
  const taskOf = (row: Row) => {
    const link = rowTask(row)
    return link && tasks?.[taskRef(link)]
  }
  // Following rows are judged on their tracker dates, as drawn; the card goes into the stored plan.
  const drawn = tasks ? followTracker(content, taskOf) : content
  const visible = shownRows(drawn, planning, tasks && taskOf)
  const slot = Math.min(
    Math.max(
      Math.round((at.y - rowsTop(content, planning)) / rowHeight(content, planning.enabled)),
      0,
    ),
    visible.length,
  )
  const before = visible[slot]?.row.id ?? null
  const next = insertRow(
    content,
    makeRow(content, task, day),
    before,
    visible[slot - 1]?.depth ?? 0,
  )
  return next && !overFull(content, next) ? next : null
}

/** The range and scale that show every bar, stage and milestone with a little room around them;
 * null for an empty plan or one longer than a Gantt may be. */
export function fitToPlan(content: GanttContent): GanttContent | null {
  let first = Infinity
  let last = -Infinity
  const take = (day: string) => {
    const at = parseDay(day)
    first = Math.min(first, at)
    last = Math.max(last, at)
  }
  for (const row of content.rows) {
    take(row.start)
    take(row.end)
    for (const stage of row.stages ?? []) {
      take(stage.start)
      take(stage.end)
    }
  }
  content.milestones.forEach((m) => take(m.date))
  if (first === Infinity) return null
  const room = Math.max(1, Math.round((last - first) * 0.05))
  const start = first - room
  const end = last + room
  if (!fitsRange(start, end)) return null
  const days = end - start + 1
  const scale: Scale = days <= 21 ? 'day' : days <= 120 ? 'week' : days <= 550 ? 'month' : 'quarter'
  return { ...content, start: formatDay(start), end: formatDay(end), scale }
}

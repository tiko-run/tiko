import type { Row } from '@/modules/gantt/rows'
import type { Field } from '@/api/planning'
import type { Task } from '@/api/tasks'
import { shortDate } from '@/lib/time'
import type { GanttContent } from '@/modules/gantt/schema'

// Mirror MAX_COLUMNS, MAX_VALUES and the value length in backend/app/domain/modules/gantt.py.
export const MAX_COLUMNS = 10
export const MAX_VALUES = 20
export const MAX_VALUE = 100
export const COLUMN_WIDTH = 88
// Mirror the column width bounds in backend/app/domain/modules/gantt.py.
export const COLUMN_WIDTHS = { min: 48, max: 320 }
// The "+" header that opens the column picker, kept even with no columns yet.
export const ADD_COLUMN_WIDTH = 28

/** Room the field columns take between the titles and the timeline; none with Planning off. */
// The block's own right border, between the last column and the timeline.
const COLUMNS_BORDER = 1

export function columnsWidth(content: GanttContent, planning: boolean) {
  if (!planning) return 0
  const columns = (content.columns ?? []).reduce((sum, id) => sum + columnWidth(content, id), 0)
  return columns + ADD_COLUMN_WIDTH + COLUMNS_BORDER
}

/** A column's own width, or the default one. */
export function columnWidth(content: GanttContent, field: string) {
  const widths = content.columnWidths
  return widths && Object.hasOwn(widths, field) ? widths[field] : COLUMN_WIDTH
}

/** Sets a column's width; the default one is not stored, so older boards stay the same. */
export function setColumnWidth(content: GanttContent, field: string, width: number): GanttContent {
  const { [field]: _old, ...rest } = content.columnWidths ?? {}
  const widths = width === COLUMN_WIDTH ? rest : { ...rest, [field]: width }
  const { columnWidths: _widths, ...bare } = content
  return Object.keys(widths).length ? { ...bare, columnWidths: widths } : bare
}

/** The row's own value, or the nearest ancestor's when it has none. */
export function cellValue(rows: Row[], row: Row, field: string) {
  const byId = new Map(rows.map((r) => [r.id, r]))
  let at: Row | undefined = row
  while (at) {
    const value = at.values?.[field]
    if (value) return { value, own: at === row }
    at = at.parent ? byId.get(at.parent) : undefined
  }
  return { value: '', own: false }
}

/** Sets or clears one value; a row left without values loses the key, as older rows have. */
export function setValue(row: Row, field: string, text: string): Row {
  const { [field]: _old, ...rest } = row.values ?? {}
  const value = text.trim().slice(0, MAX_VALUE)
  const values = value ? { ...rest, [field]: value } : rest
  if (value && Object.keys(values).length > MAX_VALUES) return row
  const { values: _values, ...bare } = row
  return Object.keys(values).length ? { ...bare, values } : bare
}

/** Shows a field as the last column, or hides it; hiding keeps the values in the rows but
 * drops the column's width. */
export function toggleColumn(content: GanttContent, field: string): GanttContent {
  const columns = content.columns ?? []
  const shown = columns.includes(field)
  const next = shown
    ? columns.filter((id) => id !== field)
    : columns.length < MAX_COLUMNS
      ? [...columns, field]
      : columns
  const { columns: _columns, ...rest } = shown
    ? setColumnWidth(content, field, COLUMN_WIDTH)
    : content
  return next.length ? { ...rest, columns: next } : rest
}

/** Whether a cell may take the text; board documents keep any string as it came. */
export function fits(field: Pick<Field, 'type' | 'options'> | undefined, text: string) {
  if (!text || !field || field.type === 'text') return true
  if (field.type === 'number') return /^-?\d+(\.\d+)?$/.test(text)
  return field.options.includes(text)
}

/** Options typed as one line, comma-separated, without blanks or repeats; repeats are found
 * the way the server folds case, so "Straße" and "STRASSE" are one. */
export function splitOptions(text: string) {
  const seen = new Set<string>()
  const fold = (o: string) => o.toUpperCase().toLowerCase()
  return text
    .split(',')
    .map((o) => o.trim().slice(0, 40))
    .filter((o) => o && !seen.has(fold(o)) && seen.add(fold(o)))
}

/** A tracker field's values on a task from the field's own site (spec 061). */
export function trackerValues(field: Field, task: Task | undefined) {
  if (task?.state !== 'ok') return []
  if (field.site) {
    try {
      if (new URL(task.url).hostname !== field.site) return []
    } catch {
      return []
    }
  }
  return task.fields?.[field.tracker_field ?? ''] ?? []
}

/** A tracker value as a cell shows it: a date field's `YYYY-MM-DD` in words, "Dec 8". */
export function trackerLabel(field: Pick<Field, 'type'>, value: string) {
  const day = field.type === 'date' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null
  return day ? shortDate(new Date(+day[1], +day[2] - 1, +day[3]).getTime()) : value
}

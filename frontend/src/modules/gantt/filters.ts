import type { Field, Filters } from '@/api/planning'
import type { Task } from '@/api/tasks'
import { trackerLabel, trackerValues } from '@/modules/gantt/fields'
import type { Row } from '@/modules/gantt/rows'
import type { GanttContent } from '@/modules/gantt/schema'
import { visibleRows, type TreeRow } from '@/modules/gantt/tree'
import type { PlanningState } from '@/planning/context'

// Mirror MAX_FILTERS and MAX_FILTER_VALUES in backend/app/domain/modules/gantt.py.
export const MAX_FILTERS = 20
export const MAX_FILTER_VALUES = 20
export const PERSON = 'person'
export const TEAM = 'team'
// The strip of views and filter chips above the Gantt, shown with Planning on.
export const FILTER_BAR = 36

/** "Q4, Q1" holds two values; each one matches on its own. */
export function parts(value: string) {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

/** The filters in effect: none with Planning off, so the Gantt shows every row as before. */
export function activeFilters(content: GanttContent, planning: boolean): Filters | null {
  const filters = planning ? content.filters : undefined
  return filters && Object.keys(filters).length ? filters : null
}

function inherited(byId: Map<string, Row>, row: Row, field: string) {
  for (let at: Row | undefined = row; at; at = at.parent ? byId.get(at.parent) : undefined) {
    const value = at.values?.[field]
    if (value) return value
  }
  return ''
}

export type TaskOf = (row: Row) => Task | undefined

/** A tracker field's values on the row's task, each item whole: "Doe, John" stays one. */
export function trackerItems(field: Field, row: Row, taskOf: TaskOf) {
  return trackerValues(field, taskOf(row))
}

type Verdict = 'match' | 'miss' | 'blank'

/** One field's values match any of them; "blank" when the row has no value of its own to test.
 * Without the tasks at hand a tracker field's filter lets every row through. */
function keyVerdict(
  row: Row,
  key: string,
  wanted: string[],
  byId: Map<string, Row>,
  planning: PlanningState,
  taskOf?: TaskOf,
): Verdict {
  const people = (row.stages ?? []).flatMap((stage) => stage.people)
  if (key === PERSON) {
    if (!people.length) return 'blank'
    return people.some((id) => wanted.includes(id)) ? 'match' : 'miss'
  }
  const field = planning.fields.find((f) => f.id === key)
  if (field?.kind === 'tracker') {
    if (!taskOf) return 'match'
    const items = trackerItems(field, row, taskOf)
    if (!items.length) return 'blank'
    return items.some((item) => wanted.includes(item)) ? 'match' : 'miss'
  }
  if (parts(inherited(byId, row, key)).some((part) => wanted.includes(part))) return 'match'
  // A team takes part where one of its people has a stage, whatever the row's own team.
  if (key !== TEAM) return 'miss'
  const teams = new Set(planning.people.flatMap((p) => (people.includes(p.id) ? p.teams : [])))
  return wanted.some((team) => teams.has(team)) ? 'match' : 'miss'
}

/** Rows to draw: the open ones that match the filters, with the parents of every match. A row
 * under a match that leaves a filtered field blank shows too: an epic of a hypothesis rarely
 * repeats the hypothesis's teams. */
export function shownRows(
  content: GanttContent,
  planning: PlanningState,
  taskOf?: TaskOf,
): TreeRow[] {
  const all = visibleRows(content.rows)
  const filters = activeFilters(content, planning.enabled)
  if (!filters) return all
  const byId = new Map(content.rows.map((r) => [r.id, r]))
  const keep = new Set<string>()
  const matched = new Set<string>()
  // Rows come parent first, so a parent's verdict is known before its children's.
  const underMatch = (row: Row) => {
    for (let up = row.parent ? byId.get(row.parent) : undefined; up;) {
      if (matched.has(up.id)) return true
      up = up.parent ? byId.get(up.parent) : undefined
    }
    return false
  }
  // A parent is tested too: a team often owns the whole item, while its children carry their own.
  content.rows.forEach((row) => {
    const verdicts = Object.entries(filters).map(([key, wanted]) =>
      keyVerdict(row, key, wanted, byId, planning, taskOf),
    )
    if (verdicts.every((v) => v === 'match')) matched.add(row.id)
    else if (verdicts.includes('miss') || !underMatch(row)) return
    for (let at: Row | undefined = row; at && !keep.has(at.id);) {
      keep.add(at.id)
      at = at.parent ? byId.get(at.parent) : undefined
    }
  })
  return all.filter(({ row }) => keep.has(row.id))
}

/** What a filter on `key` can pick: values typed in this Gantt, teams of people, people on stages. */
export function filterOptions(
  content: GanttContent,
  planning: PlanningState,
  key: string,
  taskOf?: TaskOf,
): { value: string; label: string }[] {
  const chosen = content.filters?.[key] ?? []
  const field = planning.fields.find((f) => f.id === key)
  if (field?.kind === 'tracker') {
    const values = new Set(chosen)
    if (taskOf) {
      for (const row of content.rows) trackerItems(field, row, taskOf).forEach((v) => values.add(v))
    }
    return [...values]
      .sort((a, b) => a.localeCompare(b))
      .map((value) => ({ value, label: trackerLabel(field, value) }))
  }
  if (key === PERSON) {
    const used = new Set([...content.rows.flatMap((r) => r.stages ?? []).flatMap((s) => s.people)])
    return planning.people
      .filter((p) => used.has(p.id) || chosen.includes(p.id))
      .map((p) => ({ value: p.id, label: p.name }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }
  const values = new Set(chosen)
  for (const row of content.rows) parts(row.values?.[key] ?? '').forEach((v) => values.add(v))
  if (key === TEAM) planning.people.forEach((p) => p.teams.forEach((t) => values.add(t)))
  return [...values].sort((a, b) => a.localeCompare(b)).map((value) => ({ value, label: value }))
}

/** Picks or drops one value; a filter left without values goes, as does an empty set. */
export function toggleFilter(content: GanttContent, key: string, value: string): GanttContent {
  const current = content.filters?.[key] ?? []
  const values = current.includes(value)
    ? current.filter((v) => v !== value)
    : current.length < MAX_FILTER_VALUES
      ? [...current, value]
      : current
  const { [key]: _old, ...rest } = content.filters ?? {}
  const next = values.length ? { ...rest, [key]: values } : rest
  if (Object.keys(next).length > MAX_FILTERS) return content
  return withFilters(content, next)
}

export function withFilters(content: GanttContent, filters: Filters): GanttContent {
  const { filters: _filters, ...rest } = content
  return Object.keys(filters).length ? { ...rest, filters } : rest
}

/** Same keys with the same values, in any order: the view the Gantt shows now. */
export function sameFilters(a: Filters, b: Filters) {
  const keys = Object.keys(a)
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => {
    const x = a[key]
    const y = b[key] ?? []
    return x.length === y.length && x.every((v) => y.includes(v))
  })
}

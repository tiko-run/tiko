import { useQuery, type QueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { fetchJson } from '@/api/client'

// Mirrors `Hue` in backend/app/domain/planning.py.
export const HUES = [25, 60, 75, 150, 200, 250, 300, 340] as const
export type Hue = (typeof HUES)[number]

const stageTypeSchema = z.object({
  id: z.string(),
  name: z.string(),
  hue: z.number(),
  archived: z.boolean(),
})
export type StageType = z.infer<typeof stageTypeSchema>

const timeOffSchema = z.object({ id: z.string(), start: z.string(), end: z.string() })
export type TimeOff = z.infer<typeof timeOffSchema>

const personSchema = z.object({
  id: z.string(),
  name: z.string(),
  teams: z.array(z.string()),
  source: z.enum(['manual', 'tracker']),
  archived: z.boolean(),
  off: z.array(timeOffSchema),
  /** The webhook that owns name and teams; null for people kept by hand (spec 060). */
  from_hook: z.string().nullish(),
})
export type Person = z.infer<typeof personSchema>

export const FIELD_TYPES = ['text', 'number', 'list'] as const
export type FieldType = (typeof FIELD_TYPES)[number]

const fieldSchema = z.object({
  id: z.string(),
  name: z.string(),
  archived: z.boolean(),
  /** Set when the field is made (spec 061); a list cell holds one of `options`. */
  // A tracker field keeps the tracker's type, such as `option` or `user`.
  type: z.string().default('text'),
  options: z.array(z.string()).default([]),
  /** `tracker`: the cells show the task's value from `source` and take none. */
  kind: z.enum(['own', 'tracker']).default('own'),
  source: z.string().nullish(),
  site: z.string().nullish(),
  tracker_field: z.string().nullish(),
})
export type Field = z.infer<typeof fieldSchema>

// Field id or "person" to the values a row must match, as a Gantt's `filters` keeps them.
const filtersSchema = z.record(z.string(), z.array(z.string()))
export type Filters = z.infer<typeof filtersSchema>

const viewSchema = z.object({ id: z.string(), name: z.string(), filters: filtersSchema })
export type SavedView = z.infer<typeof viewSchema>

const planningSchema = z.object({
  enabled: z.boolean(),
  types: z.array(stageTypeSchema),
  people: z.array(personSchema),
  fields: z.array(fieldSchema),
  views: z.array(viewSchema),
  daysOff: z.array(z.string()),
})
export type Planning = z.infer<typeof planningSchema>

export const PLANNING_KEY = ['planning']
// Someone changed the instance's lists; the board's socket tells, the board rereads them.
export const PLANNING_CHANGED_EVENT = 'tiko:planning-changed'

/** What a guest gets in a board's public payload: the types and people its Gantts use. */
export const boardPlanningSchema = z.object({
  types: z.array(stageTypeSchema),
  people: z.array(personSchema),
  fields: z.array(fieldSchema),
  daysOff: z.array(z.string()),
})
export type BoardPlanning = z.infer<typeof boardPlanningSchema>

export function getPlanning() {
  return fetchJson('/api/planning', planningSchema)
}

export function setPlanning(enabled: boolean) {
  return fetchJson('/api/planning', planningSchema, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  })
}

export function addStageType(input: { name: string; hue: Hue }) {
  return fetchJson('/api/planning/types', stageTypeSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function changeStageType(
  id: string,
  change: { name?: string; hue?: Hue; archived?: boolean },
) {
  return fetchJson(`/api/planning/types/${encodeURIComponent(id)}`, stageTypeSchema, {
    method: 'PATCH',
    body: JSON.stringify(change),
  })
}

export function addPerson(input: { name: string; teams?: string[]; source?: Person['source'] }) {
  return fetchJson('/api/planning/people', personSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function changePerson(
  id: string,
  change: { name?: string; teams?: string[]; archived?: boolean },
) {
  return fetchJson(`/api/planning/people/${encodeURIComponent(id)}`, personSchema, {
    method: 'PATCH',
    body: JSON.stringify(change),
  })
}

export function addField(name: string, type: FieldType = 'text', options: string[] = []) {
  return fetchJson('/api/planning/fields', fieldSchema, {
    method: 'POST',
    body: JSON.stringify(type === 'text' ? { name } : { name, type, options }),
  })
}

export function changeField(
  id: string,
  change: { name?: string; archived?: boolean; options?: string[] },
) {
  return fetchJson(`/api/planning/fields/${encodeURIComponent(id)}`, fieldSchema, {
    method: 'PATCH',
    body: JSON.stringify(change),
  })
}

export function addView(input: { name: string; filters: Filters }) {
  return fetchJson('/api/planning/views', viewSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function removeView(id: string) {
  return fetchJson(`/api/planning/views/${encodeURIComponent(id)}`, z.null(), {
    method: 'DELETE',
  })
}

/** Replaces the instance's days off; answers with them sorted and without repeats. */
export function setDaysOff(dates: string[]) {
  return fetchJson('/api/planning/days-off', z.object({ dates: z.array(z.string()) }), {
    method: 'PUT',
    body: JSON.stringify({ dates }),
  })
}

/** Marks a person away from `start` to `end`, both ISO days; answers with the person. */
export function addTimeOff(personId: string, span: { start: string; end: string }) {
  return fetchJson(`/api/planning/people/${encodeURIComponent(personId)}/off`, personSchema, {
    method: 'POST',
    body: JSON.stringify(span),
  })
}

export function removeTimeOff(personId: string, offId: string) {
  const path = `${encodeURIComponent(personId)}/off/${encodeURIComponent(offId)}`
  return fetchJson(`/api/planning/people/${path}`, personSchema, { method: 'DELETE' })
}

const workloadSchema = z.object({
  weeks: z.array(
    z.object({ start: z.string(), stages: z.number(), overlap: z.boolean(), off: z.boolean() }),
  ),
  // Board, row and type are null for a board the reader cannot open.
  stages: z.array(
    z.object({
      board: z.string().nullable(),
      boardName: z.string().nullable(),
      row: z.string().nullable(),
      type: z.string().nullable(),
      start: z.string(),
      end: z.string(),
    }),
  ),
})
export type Workload = z.infer<typeof workloadSchema>

/** A person's stages on every board over the weeks from the current one. */
export function getWorkload(personId: string) {
  return fetchJson(`/api/planning/people/${encodeURIComponent(personId)}/workload`, workloadSchema)
}

export function usePlanningQuery(enabled = true) {
  return useQuery({ queryKey: PLANNING_KEY, queryFn: getPlanning, enabled, staleTime: 60_000 })
}

/** A hue no active type has yet, so a new type stands apart from the others. */
export function freeHue(types: StageType[]): Hue {
  const active = types.filter((t) => !t.archived)
  const used = new Set(active.map((t) => t.hue))
  return HUES.find((h) => !used.has(h)) ?? HUES[active.length % HUES.length]
}

function storeInList<K extends 'types' | 'people' | 'fields' | 'views'>(
  queryClient: QueryClient,
  list: K,
  saved: Planning[K][number],
) {
  queryClient.setQueryData<Planning>(PLANNING_KEY, (was) => {
    if (!was) return was
    const items: { id: string }[] = was[list]
    return {
      ...was,
      [list]: items.some((item) => item.id === saved.id)
        ? items.map((item) => (item.id === saved.id ? saved : item))
        : [...items, saved],
    }
  })
}

/** Puts a saved type into the cached list, in place or at the end. */
export function storeStageType(queryClient: QueryClient, saved: StageType) {
  storeInList(queryClient, 'types', saved)
}

/** Puts a saved person into the cached list, in place or at the end. */
export function storePerson(queryClient: QueryClient, saved: Person) {
  storeInList(queryClient, 'people', saved)
}

/** Puts a saved field into the cached list, in place or at the end. */
export function storeField(queryClient: QueryClient, saved: Field) {
  storeInList(queryClient, 'fields', saved)
}

/** Puts a saved view at the end of the cached list. */
export function storeView(queryClient: QueryClient, saved: SavedView) {
  storeInList(queryClient, 'views', saved)
}

export function dropView(queryClient: QueryClient, id: string) {
  queryClient.setQueryData<Planning>(
    PLANNING_KEY,
    (was) => was && { ...was, views: was.views.filter((view) => view.id !== id) },
  )
}

/** Splits "Web, Core" into teams, as the person's teams field takes them. */
export function parseTeams(text: string) {
  return [
    ...new Set(
      text
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ].slice(0, 10)
}

const importedSchema = z.object({
  counts: z.object({
    added: z.number(),
    changed: z.number(),
    archived: z.number(),
    unarchived: z.number(),
    owned_elsewhere: z.number(),
  }),
  added: z.array(z.string()),
  changed: z.array(z.string()),
  archived: z.array(z.string()),
  dry_run: z.boolean(),
})
export type Imported = z.infer<typeof importedSchema>

/** People from a table, by the webhook's rules, kept by hand; a dry run only says what changes. */
export function importPeople(input: {
  people: { name: string; teams: string[] }[]
  archive_missing: boolean
  dry_run: boolean
}) {
  return fetchJson('/api/planning/people/import', importedSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

const fieldSourceSchema = z.object({ id: z.string(), name: z.string() })
export type FieldSource = z.infer<typeof fieldSourceSchema>

const trackerFieldSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  project: z.string().nullish(),
})
export type TrackerField = z.infer<typeof trackerFieldSchema>

/** Task sources a Gantt column can read fields from. */
export function listFieldSources() {
  return fetchJson('/api/planning/field-sources', z.array(fieldSourceSchema))
}

export function findTrackerFields(source: string, q: string) {
  const query = new URLSearchParams({ q })
  return fetchJson(
    `/api/planning/field-sources/${encodeURIComponent(source)}/fields?${query}`,
    z.array(trackerFieldSchema),
  )
}

export function addTrackerField(source: string, field: string) {
  return fetchJson('/api/planning/fields/tracker', fieldSchema, {
    method: 'POST',
    body: JSON.stringify({ source, field }),
  })
}

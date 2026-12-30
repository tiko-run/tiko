import type { GanttContent } from '@/modules/gantt/schema'
import { canon } from '@/live/doc'
import { follows, parentIds } from '@/modules/gantt/follow'
import { MAX_LINKS } from '@/modules/gantt/plan'
import { fitsRange, formatDay, parseDay } from '@/modules/gantt/timeline'
import { MAX_DEPTH, movingDepth, movingRows, moveRows } from '@/modules/gantt/tree'

type Row = GanttContent['rows'][number]

// Mirrors MAX_ROWS in rows.ts, which reads this file's callers.
const MAX_ROWS = 1000

/** Where the rows land: after the row above the gap, at a level; null for the end of the plan. */
export type Place = { aboveId: string | null; depth: number } | null

export type Moved = {
  from: GanttContent
  to: GanttContent
  /** The moved rows as the target has them, in plan order. */
  ids: string[]
  /** Rows whose id the target already had, by their old id. */
  renamed: Record<string, string>
  /** Links to rows that stayed; two plans cannot share a line. */
  unlinked: number
}

export type Refused = {
  refused: 'planned' | 'rows' | 'deep' | 'links'
  key?: string
  source?: string
}

const samePlan = (row: Row, task: Row) =>
  row.key === task.key && (!row.source || !task.source || row.source === task.source)

/**
 * Takes rows, each with everything under it, out of one plan and into another as they are: dates,
 * stages, values and the links among them. All of them or none. The same move as
 * backend/app/domain/gantt_move.py, checked by move.fixtures.json; neither plan is cleaned up here.
 */
export function moveAcross(
  from: GanttContent,
  to: GanttContent,
  ids: Iterable<string>,
  place: Place,
  newId: () => string,
): Moved | Refused | null {
  const { tops, moving } = movingRows(from.rows, ids)
  if (tops.length === 0) return null
  const leaving = from.rows.filter((r) => moving.has(r.id))
  const twice = leaving.find((r) => r.key && to.rows.some((other) => samePlan(other, r)))
  if (twice) return { refused: 'planned', key: twice.key, source: twice.source }
  if (to.rows.length + leaving.length > MAX_ROWS) return { refused: 'rows' }
  if ((place?.depth ?? 0) + movingDepth(from.rows, tops) >= MAX_DEPTH) return { refused: 'deep' }
  const inside = from.links.filter((l) => moving.has(l.from) && moving.has(l.to))
  if (to.links.length + inside.length > MAX_LINKS) return { refused: 'links' }

  // A duplicated Gantt has the same ids as the one it was made from.
  const taken = new Set(to.rows.map((r) => r.id))
  const renamed = Object.fromEntries(
    leaving.filter((r) => taken.has(r.id)).map((r) => [r.id, newId()]),
  )
  // Own names only: a row may be called `constructor`.
  const idOf = (id: string) => (Object.hasOwn(renamed, id) ? renamed[id] : id)
  const takenStages = new Set(to.rows.flatMap((r) => (r.stages ?? []).map((s) => s.id)))
  const takenLinks = new Set(to.links.map((l) => l.id))
  const top = new Set(tops)
  const block = leaving.map((row): Row => {
    const { parent, ...rest } = row
    return {
      ...rest,
      id: idOf(row.id),
      ...(parent !== undefined && !top.has(row.id) && { parent: idOf(parent) }),
      ...(row.stages && {
        stages: row.stages.map((s) => (takenStages.has(s.id) ? { ...s, id: newId() } : s)),
      }),
    }
  })
  let next: GanttContent = {
    ...to,
    ...widened(to, block),
    rows: [...to.rows, ...block],
    links: [
      ...to.links,
      ...inside.map((l) => ({
        id: takenLinks.has(l.id) ? newId() : l.id,
        from: idOf(l.from),
        to: idOf(l.to),
      })),
    ],
  }
  if (place) next = moveRows(next, tops.map(idOf), place.aboveId, place.depth)
  const landed = new Set(block.map((r) => r.id))
  return {
    from: {
      ...from,
      rows: from.rows.filter((r) => !moving.has(r.id)),
      links: from.links.filter((l) => !moving.has(l.from) && !moving.has(l.to)),
    },
    to: next,
    ids: next.rows.filter((r) => landed.has(r.id)).map((r) => r.id),
    renamed,
    unlinked: from.links.filter((l) => moving.has(l.from) !== moving.has(l.to)).length,
  }
}

/** The plan's dates stretched over the rows; as they were when that is longer than a Gantt may be. */
function widened(plan: GanttContent, rows: Row[]) {
  const days = rows.flatMap((r) => [r, ...(r.stages ?? [])])
  const start = Math.min(parseDay(plan.start), ...days.map((d) => parseDay(d.start)))
  const end = Math.max(parseDay(plan.end), ...days.map((d) => parseDay(d.end)))
  return fitsRange(start, end) ? { start: formatDay(start), end: formatDay(end) } : {}
}

/**
 * The plan with a copy of a branch right after it, or null when the branch holds a tracker task (a
 * task is planned once) or more lines than the plan has room for.
 */
export function duplicateBranch(
  content: GanttContent,
  id: string,
  newId: () => string,
): GanttContent | null {
  const { moving } = movingRows(content.rows, [id])
  const branch = content.rows.filter((r) => moving.has(r.id))
  if (branch.length === 0 || branch.some((r) => r.key)) return null
  const ids = new Map(branch.map((r) => [r.id, newId()]))
  const copy = branch.map((r): Row => ({
    ...r,
    id: ids.get(r.id)!,
    ...(r.parent !== undefined && { parent: ids.get(r.parent) ?? r.parent }),
    ...(r.stages && { stages: r.stages.map((s) => ({ ...s, id: newId() })) }),
  }))
  const end = content.rows.findIndex((r) => r.id === branch.at(-1)!.id) + 1
  const links = content.links.filter((l) => moving.has(l.from) && moving.has(l.to))
  if (content.links.length + links.length > MAX_LINKS) return null
  return {
    ...content,
    rows: [...content.rows.slice(0, end), ...copy, ...content.rows.slice(end)],
    links: [
      ...content.links,
      ...links.map((l) => ({ id: newId(), from: ids.get(l.from)!, to: ids.get(l.to)! })),
    ],
  }
}

/**
 * Whether two states of a plan hold the same work. The shared document returns lines in its own
 * order, and rows that follow the tracker take its dates by themselves: neither is someone's edit.
 */
export function sameWork(a: GanttContent, b: GanttContent) {
  const plain = (plan: GanttContent) => {
    const parents = parentIds(plan)
    return canon({
      ...plan,
      rows: plan.rows.map(({ collapsed, start, end, ...row }) => ({
        ...row,
        ...(collapsed && { collapsed }),
        ...(!follows({ ...row, start, end }, parents.has(row.id)) && { start, end }),
      })),
      links: plan.links.toSorted((x, y) => (x.id < y.id ? -1 : 1)),
      milestones: plan.milestones.toSorted((x, y) => (x.id < y.id ? -1 : 1)),
    })
  }
  return plain(a) === plain(b)
}

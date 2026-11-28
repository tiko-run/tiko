import { spanOf } from '@/modules/gantt/rows'
import type { GanttContent } from '@/modules/gantt/schema'
import type { Span } from '@/modules/gantt/timeline'
import { depths, shiftBranch, subtreeEnd } from '@/modules/gantt/tree'

type Row = GanttContent['rows'][number]

/** Every row's bar: its own dates and everything under it. */
function branchSpans(rows: Row[]) {
  const out = new Map<string, Span>(rows.map((r) => [r.id, spanOf(r)]))
  // A subtree follows its row, so walking back finishes a child before its parent takes it in.
  for (let i = rows.length - 1; i >= 0; i--) {
    const { id, parent } = rows[i]
    const own = out.get(id)!
    const up = parent ? out.get(parent) : undefined
    if (!parent || !up) continue
    out.set(parent, { start: Math.min(up.start, own.start), end: Math.max(up.end, own.end) })
  }
  return out
}

/** Rows whose dates or stages the change itself set. */
function editedIds(before: GanttContent, after: GanttContent) {
  const was = new Map(before.rows.map((r) => [r.id, r]))
  const out = new Set<string>()
  for (const row of after.rows) {
    const old = was.get(row.id)
    const same =
      old &&
      old.start === row.start &&
      old.end === row.end &&
      JSON.stringify(old.stages ?? []) === JSON.stringify(row.stages ?? [])
    if (!same) out.add(row.id)
  }
  return out
}

function ancestors(rows: Row[], id: string) {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const out = new Set<string>()
  for (let at = byId.get(id)?.parent; at && !out.has(at); at = byId.get(at)?.parent) out.add(at)
  return out
}

/**
 * Pushes later every row that waits for one the change moved or stretched past its start, so it
 * starts the day after; the wait never pulls a row earlier, and a line already amber stays so. A branch the person changed, a branch
 * with a row that follows its tracker and a link inside one branch stay as they are, their line
 * amber. The API does the same (backend/app/domain/gantt_steps.py, push.fixtures.json).
 */
export function pushDependents(
  before: GanttContent,
  after: GanttContent,
): { content: GanttContent; pushed: string[] } {
  const still = { content: after, pushed: [] }
  if (after.links.length === 0) return still
  const was = branchSpans(before.rows)
  const edited = editedIds(before, after)
  const parents = new Set(after.rows.flatMap((r) => r.parent ?? []))
  const fixed = (rows: Row[], id: string) => {
    const at = rows.findIndex((r) => r.id === id)
    return rows
      .slice(at, subtreeEnd(rows, at))
      .some((r) => edited.has(r.id) || (r.follow && !parents.has(r.id)))
  }
  let content = after
  let spans = branchSpans(content.rows)
  const pushed = new Set<string>()
  // A parent first: a row under it moves with it and then needs only what is left, if anything.
  const depth = depths(after.rows)
  const order = [...after.links].sort((a, b) => (depth.get(a.to) ?? 0) - (depth.get(b.to) ?? 0))
  // A circle stops at its amber line; a change that still never settles pushes nothing.
  for (let pass = 0; pass <= after.rows.length; pass++) {
    let moved = false
    for (const link of order) {
      const from = spans.get(link.from)
      const to = spans.get(link.to)
      const old = was.get(link.from)
      if (!from || !to || !old || from.end <= old.end || to.start > from.end) continue
      // A line that was amber already stays so: people left that overlap there on purpose.
      const wasTo = was.get(link.to)
      if (wasTo && wasTo.start <= old.end) continue
      if (ancestors(content.rows, link.from).has(link.to)) continue
      if (ancestors(content.rows, link.to).has(link.from)) continue
      if (fixed(content.rows, link.to)) continue
      content = shiftBranch(content, link.to, from.end + 1 - to.start)
      spans = branchSpans(content.rows)
      pushed.add(link.to)
      moved = true
    }
    if (!moved)
      return { content, pushed: content.rows.flatMap((r) => (pushed.has(r.id) ? r.id : [])) }
  }
  return still
}

/** One drag of a bar: the plan as the drag found it, and the rows it pushed on the way. */
export type Gesture = { base: GanttContent; moved: Set<string> }

/**
 * `pushDependents` for one frame of a drag, measured from where the drag began: rows pushed on an
 * earlier frame go back first, so dragging back within the same drag takes the push back too.
 */
export function pushInGesture(gesture: Gesture, next: GanttContent) {
  const back = new Map(gesture.base.rows.map((r) => [r.id, r]))
  const input = {
    ...next,
    rows: next.rows.map((r) => (gesture.moved.has(r.id) && back.get(r.id)) || r),
  }
  const result = pushDependents(gesture.base, input)
  result.content.rows.forEach((r, i) => {
    if (r !== input.rows[i]) gesture.moved.add(r.id)
  })
  return result
}

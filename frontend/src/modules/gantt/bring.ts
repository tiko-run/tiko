import type { GanttContent } from '@/modules/gantt/schema'
import { MAX_LINKS } from '@/modules/gantt/plan'
import { MAX_ROWS } from '@/modules/gantt/rows'
import {
  MAX_DEPTH,
  addChild,
  depths,
  insertRow,
  moveSubtree,
  subtreeEnd,
} from '@/modules/gantt/tree'

type Row = GanttContent['rows'][number]

/**
 * A task to bring for one already in the plan, `of` naming that task by key (spec 059): under
 * it, or linked to it (`link`: "of <out> key" or "of <in> key"), with a dependency line or not.
 */
export type Brought = {
  key: string
  source: string
  of: string
  link?: 'out' | 'in'
  line?: boolean
}

export type Landed = {
  content: GanttContent
  /** Rows the bring made, and rows from the same Add it moved under their parent. */
  added: string[]
  moved: string[]
  /** Dependency lines drawn, and their ids. */
  lines: number
  lineIds: string[]
  /** Tasks left out: already planned elsewhere, too deep, or past the row limit. */
  already: number
  deep: number
  full: number
}

export type Make = {
  /** A new row for a task; ids and dates come from outside, so landing stays pure. */
  row: (task: { key: string; source: string }) => Row
  linkId: () => string
}

const same = (row: Row, key: string, source: string) =>
  row.key === key && (!row.source || row.source === source)

function related(rows: Row[], a: string, b: string) {
  const byId = new Map(rows.map((r) => [r.id, r]))
  const up = (id: string, other: string) => {
    for (let at = byId.get(id)?.parent; at; at = byId.get(at)?.parent) if (at === other) return true
    return false
  }
  return up(a, b) || up(b, a)
}

/** A line `to` waits for `from`, unless the pair has one, they share a branch, or it is full. */
function line(content: GanttContent, from: string, to: string, make: Make) {
  if (from === to || related(content.rows, from, to)) return null
  if (content.links.length >= MAX_LINKS) return null
  if (content.links.some((l) => l.from === from && l.to === to)) return null
  return { ...content, links: [...content.links, { id: make.linkId(), from, to }] }
}

/**
 * Puts brought tasks into the plan in the order given: a task under its task's row (so a deeper
 * level that follows its parents lands under them), a linked task right after its task's branch
 * at the same level. A task already in the plan is not added again; a row from the same Add
 * (`fresh`), still at the top and without children, moves under its parent. Lines join a task
 * and its linked one, wherever that one is.
 */
export function land(
  content: GanttContent,
  items: Brought[],
  fresh: ReadonlySet<string>,
  make: Make,
): Landed {
  const out: Landed = {
    content,
    added: [],
    moved: [],
    lines: 0,
    lineIds: [],
    already: 0,
    deep: 0,
    full: 0,
  }
  // The last linked row put after each task, so the next one follows it.
  const lastAfter = new Map<string, string>()
  const draw = (task: Row, other: Row, item: Brought) => {
    if (!item.line) return
    const [from, to] = item.link === 'in' ? [other.id, task.id] : [task.id, other.id]
    const next = line(out.content, from, to, make)
    if (next) {
      out.content = next
      out.lines++
      out.lineIds.push(next.links[next.links.length - 1].id)
    }
  }
  for (const item of items) {
    const rows = out.content.rows
    const parent = rows.find((r) => same(r, item.of, item.source))
    if (!parent) continue
    const existing = rows.find((r) => same(r, item.key, item.source))
    if (item.link) {
      if (existing) {
        if (existing.id !== parent.id) out.already++
        draw(parent, existing, item)
        continue
      }
      if (rows.length >= MAX_ROWS) {
        out.full++
        continue
      }
      const anchor = rows.find((r) => r.id === lastAfter.get(parent.id)) ?? parent
      const end = subtreeEnd(rows, rows.indexOf(anchor))
      const row = make.row({ key: item.key, source: item.source })
      const placed = insertRow(
        out.content,
        row,
        rows[end]?.id ?? null,
        depths(rows).get(parent.id)!,
      )
      if (!placed) continue
      out.content = placed
      out.added.push(row.id)
      lastAfter.set(parent.id, row.id)
      draw(parent, row, item)
      continue
    }
    const depth = depths(rows).get(parent.id)! + 1
    if (existing) {
      const alone = !existing.parent && !rows.some((r) => r.parent === existing.id)
      if (!fresh.has(existing.id) || !alone || existing.id === parent.id) out.already++
      else if (depth >= MAX_DEPTH) out.deep++
      else {
        const end = subtreeEnd(rows, rows.indexOf(parent))
        // The row may itself be the one right after the branch: land before the one after it.
        const before = rows.slice(end).find((r) => r.id !== existing.id)
        out.content = moveSubtree(out.content, existing.id, before?.id ?? null, depth)
        out.moved.push(existing.id)
      }
      continue
    }
    if (depth >= MAX_DEPTH) out.deep++
    else if (rows.length >= MAX_ROWS) out.full++
    else {
      const row = make.row({ key: item.key, source: item.source })
      out.content = addChild(out.content, parent.id, row)
      out.added.push(row.id)
    }
  }
  return out
}

export const MAX_RULES = 20
type Rules = NonNullable<GanttContent['bring']>

/** The plan with these rules saved or, for null, dropped; past MAX_RULES new ones are not kept. */
export function withRules(
  content: GanttContent,
  remember: Record<string, Rules[string] | null>,
): GanttContent {
  if (!Object.keys(remember).length) return content
  const bring: Rules = { ...content.bring }
  // Removals first, so the room they free counts whatever order the batch has.
  for (const [id, rule] of Object.entries(remember)) if (rule === null) delete bring[id]
  for (const [id, rule] of Object.entries(remember)) {
    if (rule !== null && (Object.hasOwn(bring, id) || Object.keys(bring).length < MAX_RULES))
      bring[id] = rule
  }
  const { bring: _old, ...rest } = content
  return Object.keys(bring).length ? { ...rest, bring } : rest
}

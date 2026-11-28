import type { GanttContent } from '@/modules/gantt/schema'
import { MAX_ROWS } from '@/modules/gantt/rows'
import { MAX_DEPTH, addChild, depths, moveSubtree, subtreeEnd } from '@/modules/gantt/tree'

type Row = GanttContent['rows'][number]

/** A task to bring under one already in the plan, `of` naming that task by key (spec 059). */
export type Brought = { key: string; source: string; of: string }

export type Landed = {
  content: GanttContent
  /** Rows the bring made, and rows from the same Add it moved under their parent. */
  added: string[]
  moved: string[]
  /** Tasks left out: already planned elsewhere, too deep, or past the row limit. */
  already: number
  deep: number
  full: number
}

const same = (row: Row, key: string, source: string) =>
  row.key === key && (!row.source || row.source === source)

/**
 * Puts brought tasks under the rows of the tasks they belong to, in the order given, so a deeper
 * level that follows its parents lands under them. A task already in the plan is not added again;
 * a row from the same Add (`fresh`), still at the top and without children, moves under its parent.
 * `make` builds a new row, so this stays pure.
 */
export function land(
  content: GanttContent,
  items: Brought[],
  fresh: ReadonlySet<string>,
  make: (task: { key: string; source: string }) => Row,
): Landed {
  const out: Landed = { content, added: [], moved: [], already: 0, deep: 0, full: 0 }
  for (const item of items) {
    const rows = out.content.rows
    const parent = rows.find((r) => same(r, item.of, item.source))
    if (!parent) continue
    const depth = depths(rows).get(parent.id)! + 1
    const existing = rows.find((r) => same(r, item.key, item.source))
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
      const row = make({ key: item.key, source: item.source })
      out.content = addChild(out.content, parent.id, row)
      out.added.push(row.id)
    }
  }
  return out
}

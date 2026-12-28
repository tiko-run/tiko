import { calendar } from '@/modules/calendar'
import { gantt } from '@/modules/gantt'
import type { ModuleDef } from '@/modules/types'

export const MODULES: ModuleDef<unknown>[] = [gantt, calendar]

export function findModule(kind: string) {
  return MODULES.find((m) => m.kind === kind)
}

type Parsed = ReturnType<ModuleDef<unknown>['schema']['safeParse']>
const parsed = new WeakMap<object, { def: ModuleDef<unknown>; result: Parsed }>()

/**
 * A module's content checked against its schema, once per content: the node, its expanded view,
 * its controls, search and the task index all read the same answer (spec 063 Decision 4).
 */
export function parseContent(def: ModuleDef<unknown>, content: unknown): Parsed {
  if (typeof content !== 'object' || content === null) return def.schema.safeParse(content)
  const have = parsed.get(content)
  if (have?.def === def) return have.result
  const result = def.schema.safeParse(content)
  parsed.set(content, { def, result })
  return result
}

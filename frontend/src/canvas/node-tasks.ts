import type { Task } from '@/api/tasks'
import { hiddenIds } from '@/canvas/hidden'
import { taskRef, type TaskLink } from '@/canvas/tasks-context'
import type { AppNode } from '@/canvas/types'
import { findModule, parseContent } from '@/modules/registry'

// A node's data object stays the same while the node is only moved, so a drag never parses
// a module's content again.
const cache = new WeakMap<object, TaskLink[]>()

/** The live tasks a node holds: a card's own, or the ones inside a module. */
export function nodeTasks(node: AppNode): TaskLink[] {
  if (node.type === 'task_card') return [node.data]
  if (node.type !== 'module') return []
  const cached = cache.get(node.data)
  if (cached) return cached
  const def = findModule(node.data.kind)
  const parsed = def && parseContent(def, node.data.content)
  const tasks = def && parsed?.success ? def.keys(parsed.data) : []
  cache.set(node.data, tasks)
  return tasks
}

/** Whether the board holds tasks of two or more trackers. */
export function hasMixedSources(nodes: AppNode[], defaultSource: string) {
  let first: string | undefined
  for (const node of nodes) {
    for (const task of nodeTasks(node)) {
      const source = task.source || defaultSource
      first ??= source
      if (source !== first) return true
    }
  }
  return false
}

/**
 * Refs of the tasks a module that draws the whole board shows, as one string that stays equal
 * while elements only move. Empty when no such module is on the board. What a frame hides is
 * left out: the calendar must not give it away. So are the tasks such a module holds itself:
 * they belong to it alone, and another one must not lose them when they leave the first.
 */
export function boardRefs(nodes: AppNode[]) {
  const drawsAll = (n: AppNode) =>
    n.type === 'module' && Boolean(findModule(n.data.kind)?.boardTasks)
  if (!nodes.some(drawsAll)) return ''
  const hidden = hiddenIds(nodes)
  const refs = nodes
    .filter((n) => !hidden.has(n.id) && !drawsAll(n))
    .flatMap((n) => nodeTasks(n).map(taskRef))
  return [...new Set(refs)].join('\n')
}

/** The tasks behind `boardRefs`, each once however many cards and rows point at it. */
export function tasksOf(refs: string, tasks: Record<string, Task>): Task[] {
  if (!refs) return []
  return [...new Set(refs.split('\n').flatMap((ref) => tasks[ref] ?? []))]
}

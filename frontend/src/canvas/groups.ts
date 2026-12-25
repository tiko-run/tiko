import type { NodeChange } from '@xyflow/react'
import { lockOf } from '@/canvas/lock'
import type { AppNode, Grouped } from '@/canvas/types'

// What can live in a frame, so a group is always whole inside one or whole outside.
const KINDS = new Set(['task_card', 'sticky', 'shape', 'text', 'code', 'image'])

export const groupOf = (node: AppNode): string | undefined =>
  KINDS.has(node.type ?? '') ? (node.data as Grouped).group : undefined

/** The groups of a board by id; one element left alone is not a group. */
export function groupsOf(nodes: AppNode[]): Map<string, AppNode[]> {
  const groups = new Map<string, AppNode[]>()
  for (const node of nodes) {
    const id = groupOf(node)
    if (!id) continue
    const members = groups.get(id)
    if (members) members.push(node)
    else groups.set(id, [node])
  }
  for (const [id, members] of groups) if (members.length < 2) groups.delete(id)
  return groups
}

/** The groups selected whole. */
export const pickedGroups = (nodes: AppNode[]) =>
  [...groupsOf(nodes)].filter(([, members]) => members.every((n) => n.selected))

/** Elements that stay where they are because another one of their group is locked in place. */
export function heldIds(nodes: AppNode[]): Set<string> {
  return new Set(
    [...groupsOf(nodes).values()]
      .filter((members) => members.some(lockOf))
      .flatMap((members) => members.filter((n) => !lockOf(n)).map((n) => n.id)),
  )
}

/** What Group and Ungroup can do with the selected elements. */
export function groupOffers(selected: AppNode[], nodes: AppNode[]) {
  const held = heldIds(nodes)
  const free = selected.every((n) => KINDS.has(n.type ?? '') && !lockOf(n) && !held.has(n.id))
  const picked = pickedGroups(nodes)
  const already = picked.some(([, members]) => members.length === selected.length)
  return {
    group: free && selected.length > 1 && !already,
    ungroup: picked.length > 0 && picked.every(([, ms]) => ms.every((n) => !lockOf(n))),
  }
}

/** The elements put into a group; one call is one undo step. */
export function withGroup(nodes: AppNode[], ids: Set<string>, group: string): AppNode[] {
  return nodes.map((n) => (ids.has(n.id) ? ({ ...n, data: { ...n.data, group } } as AppNode) : n))
}

/** The groups selected whole taken apart. */
export function withoutGroups(nodes: AppNode[]): AppNode[] {
  const picked = new Set(pickedGroups(nodes).map(([id]) => id))
  return nodes.map((node) => {
    if (!picked.has(groupOf(node) ?? '')) return node
    const { group: _old, ...data } = node.data as Grouped
    return { ...node, data } as AppNode
  })
}

/**
 * Selection changes from the canvas made whole: a group comes and goes as one. While a box is
 * drawn (`boxing`) a group is in as long as the box takes any of it. An element picked alone out
 * of its group stays alone. `kept` hears of each node whose change was dropped.
 */
export function wholeGroups(
  changes: NodeChange<AppNode>[],
  nodes: AppNode[],
  boxing: boolean,
  kept: (id: string) => void = () => {},
): NodeChange<AppNode>[] {
  const asked = new Map<string, boolean>()
  for (const c of changes) if (c.type === 'select') asked.set(c.id, c.selected)
  if (asked.size === 0) return changes
  const wanted = new Map<string, boolean>()
  for (const members of groupsOf(nodes).values()) {
    if (!members.some((n) => asked.has(n.id))) continue
    const after = members.filter((n) => asked.get(n.id) ?? n.selected).length
    const taken = members.some((n) => asked.get(n.id))
    const whole = members.every((n) => n.selected)
    if (!boxing && !taken && !whole) continue
    const selected = boxing ? after > 0 : taken
    for (const n of members) wanted.set(n.id, selected)
  }
  if (wanted.size === 0) return changes
  const now = new Map(nodes.map((n) => [n.id, Boolean(n.selected)]))
  for (const [id, selected] of wanted)
    if (now.get(id) === selected && asked.has(id) && asked.get(id) !== selected) kept(id)
  return [
    ...changes.filter((c) => c.type !== 'select' || !wanted.has(c.id)),
    ...[...wanted]
      .filter(([id, selected]) => now.get(id) !== selected)
      .map(([id, selected]) => ({ type: 'select' as const, id, selected })),
  ]
}

/** Copies in groups of their own; a copy of one element out of a group is in none. */
export function regrouped(nodes: AppNode[], newId: () => string): AppNode[] {
  const fresh = new Map([...groupsOf(nodes).keys()].map((id) => [id, newId()]))
  return nodes.map((node) => {
    const { group, ...data } = node.data as Grouped
    if (group === undefined) return node
    const next = fresh.get(group)
    return { ...node, data: next ? { ...data, group: next } : data } as AppNode
  })
}

import type { NodeChange } from '@xyflow/react'
import { describe, expect, test } from 'vitest'
import { alignShifts, alignUnits, applyShifts, movers } from '@/canvas/align'
import { cloneSnippet, copySelection } from '@/canvas/clipboard'
import { conversionOf } from '@/canvas/code/convert'
import { reparent } from '@/canvas/frames'
import {
  groupOf,
  groupOffers,
  groupsOf,
  heldIds,
  wholeGroups,
  withGroup,
  withoutGroups,
} from '@/canvas/groups'
import { asLocked } from '@/canvas/lock'
import type { AppNode } from '@/canvas/types'

const note = (id: string, group?: string, extra: object = {}, data: object = {}) =>
  ({
    id,
    type: 'sticky',
    position: { x: 0, y: 0 },
    measured: { width: 100, height: 100 },
    data: { text: id, color: 'yellow', ...(group && { group }), ...data },
    ...extra,
  }) as AppNode
const at = (x: number, y = 0, selected = false) => ({ position: { x, y }, selected })
const on = { selected: true }
const locked = { lock: 'ann' }
const frame = {
  id: 'f',
  type: 'frame',
  position: { x: 0, y: 0 },
  measured: { width: 400, height: 400 },
  data: { title: '' },
} as AppNode

test('an element left alone, and a frame or a Gantt, are in no group', () => {
  const odd = { ...frame, data: { title: '', group: 'g' } } as AppNode
  expect(groupsOf([note('a', 'g'), odd]).size).toBe(0)
  expect(groupsOf([note('a', 'g'), note('b', 'g')]).get('g')).toHaveLength(2)
})

describe('selection', () => {
  const pick = (ids: Record<string, boolean>): NodeChange<AppNode>[] =>
    Object.entries(ids).map(([id, selected]) => ({ type: 'select', id, selected }))
  const apply = (nodes: AppNode[], ids: Record<string, boolean>, boxing = false) => {
    const next = new Map(nodes.map((n) => [n.id, Boolean(n.selected)]))
    for (const c of wholeGroups(pick(ids), nodes, boxing))
      if (c.type === 'select') next.set(c.id, c.selected)
    return [...next].filter(([, selected]) => selected).map(([id]) => id)
  }
  const free = [note('a', 'g'), note('b', 'g'), note('c')]
  const all = [note('a', 'g', on), note('b', 'g', on), note('c')]

  test('one element brings its group; leaving it with Shift leaves the group', () => {
    expect(apply(free, { a: true })).toEqual(['a', 'b'])
    expect(apply(all, { c: true })).toEqual(['a', 'b', 'c'])
    expect(apply(all, { b: false })).toEqual([])
    expect(apply(all, { a: false, b: false, c: true })).toEqual(['c'])
  })

  test('an element picked alone goes alone', () => {
    const alone = [note('a', 'g', on), note('b', 'g'), note('c')]
    expect(apply(alone, { a: false })).toEqual([])
    expect(apply(alone, { a: false, c: true })).toEqual(['c'])
  })

  test('a box keeps the group while it touches any of it', () => {
    // The box holds only `a`, so the canvas drops `b` as soon as the box changes.
    expect(apply(all, { b: false, c: true }, true)).toEqual(['a', 'b', 'c'])
    expect(apply(all, { a: false, b: false }, true)).toEqual([])
    const kept: string[] = []
    wholeGroups(pick({ b: false }), all, true, (id) => kept.push(id))
    expect(kept).toEqual(['b'])
  })

  test('changes of anything else pass as they are', () => {
    const changes = [{ type: 'remove', id: 'a' }] as NodeChange<AppNode>[]
    expect(wholeGroups(changes, all, false)).toBe(changes)
    const other = pick({ c: true })
    expect(wholeGroups(other, free, false)).toBe(other)
  })
})

describe('what is offered', () => {
  const offers = (nodes: AppNode[]) => {
    const { group, ungroup } = groupOffers(
      nodes.filter((n) => n.selected),
      nodes,
    )
    return [group && 'group', ungroup && 'ungroup'].filter(Boolean)
  }
  test('Group for several that can go into a frame, Ungroup for a whole group', () => {
    expect(offers([note('a', undefined, on)])).toEqual([])
    expect(offers([note('a', undefined, on), note('b', undefined, on)])).toEqual(['group'])
    expect(offers([note('a', 'g', on), note('b', 'g', on)])).toEqual(['ungroup'])
    expect(offers([note('a', 'g', on), note('b', 'g', on), note('c', '', on)])).toEqual([
      'group',
      'ungroup',
    ])
    expect(offers([note('a', undefined, on), { ...frame, selected: true }])).toEqual([])
  })
  test('nothing while something in it is locked', () => {
    expect(offers([note('a', 'g', on, locked), note('b', 'g', on)])).toEqual([])
    // Picked alone out of a group that a locked element holds.
    const rest = [note('a', 'g', {}, locked), note('b', 'g', on), note('c', undefined, on)]
    expect(offers(rest)).toEqual([])
  })
})

test('grouping puts groups together into one, and ungrouping takes apart only what is selected', () => {
  const nodes = [note('a', 'g'), note('b', 'g'), note('c'), note('d', 'h'), note('e', 'h')]
  const one = withGroup(nodes, new Set(['a', 'b', 'c']), 'new')
  expect(one.map(groupOf)).toEqual(['new', 'new', 'new', 'h', 'h'])
  const apart = withoutGroups(one.map((n) => ({ ...n, selected: n.id < 'd' }) as AppNode))
  expect(apart.map(groupOf)).toEqual([undefined, undefined, undefined, 'h', 'h'])
})

test('a group is in a frame whole or not at all, by its middle', () => {
  // Middle at 350 + 100 / 2: inside, though the center of `b` is outside.
  const edge = [frame, note('a', 'g', at(200)), note('b', 'g', at(380))]
  const inside = reparent(edge, ['a', 'b'])
  expect(inside.slice(1).map((n) => n.parentId)).toEqual(['f', 'f'])
  const moved = inside.map((n) => (n.id === 'b' ? { ...n, position: { x: 800, y: 0 } } : n))
  // Only `b` was moved, and the whole group leaves at the same place on the board.
  const out = reparent(moved as AppNode[], ['b'])
  expect(out.slice(1).map((n) => [n.parentId, n.position.x])).toEqual([
    [undefined, 200],
    [undefined, 800],
  ])
})

test('a locked element holds its group in place and in its frame', () => {
  const nodes = [
    frame,
    note('a', 'g', at(10, 10, true), locked),
    note('b', 'g', at(150, 10, true)),
    note('c', undefined, at(900, 0, true)),
  ]
  expect([...heldIds(nodes)]).toEqual(['b'])
  expect(movers(nodes).map((n) => n.id)).toEqual(['c'])
  expect(reparent(nodes, ['b'])).toBe(nodes)
  const drawn = asLocked(nodes[2], false, true)
  expect(drawn).toMatchObject({ draggable: false, className: 'locked' })
  expect(drawn.deletable).toBeUndefined()
  // Drawn nodes come back from the canvas: the mark goes with the lock.
  expect(asLocked(drawn, false, false).draggable).toBeUndefined()
})

test('a copy is a group of its own, and a copy of one element is in none', () => {
  const nodes = [note('a', 'g', on), note('b', 'g', on), note('c', 'h', on), note('d', 'h')]
  const copy = cloneSnippet(copySelection(nodes, [], {})!, { x: 0, y: 0 }).nodes
  const [a, b, c] = copy.map(groupOf)
  expect(a).toBe(b)
  expect(a).not.toBe('g')
  expect(a).toBeTruthy()
  expect(c).toBeUndefined()
})

describe('align', () => {
  const nodes = [
    note('a', 'g', at(100, 0, true)),
    note('b', 'g', at(250, 50, true)),
    note('c', undefined, at(0, 300, true)),
  ]
  const run = (list: AppNode[]) => {
    const { boxes, ids } = alignUnits(list)
    if (boxes.length < 2) return 'nothing to align'
    const shifts = new Map(
      [...alignShifts(boxes, 'left')].flatMap(([unit, by]) =>
        ids.get(unit)!.map((id) => [id, by] as const),
      ),
    )
    return applyShifts(list, shifts).map((n) => n.position.x)
  }

  test('a group is one element among others, and alone lines up what is inside', () => {
    expect(run(nodes)).toEqual([0, 150, 0])
    expect(run(nodes.slice(0, 2))).toEqual([100, 100])
  })

  test('a reminder on the group does not stand in the way, a locked element beside it does', () => {
    const timer = { id: 't', type: 'timer', parentId: 'a', ...at(-46, 0, true), data: {} }
    expect(run([...nodes.slice(0, 2), timer as unknown as AppNode])).toEqual([100, 100, -46])
    expect(run([...nodes.slice(0, 2), note('c', undefined, at(0, 300, true), locked)])).toBe(
      'nothing to align',
    )
  })

  test('an element called like a group is not taken for it', () => {
    const odd = note('group:g', undefined, at(0, 300, true))
    expect(run([...nodes.slice(0, 2), odd])).toEqual([0, 150, 0])
  })

  test('a group that reaches out of a selected frame moves with the frame', () => {
    const list = [
      { ...frame, ...at(500, 0, true) } as AppNode,
      note('a', 'g', { ...at(10, 10, true), parentId: 'f' }),
      note('b', 'g', at(950, 0, true)),
      note('c', undefined, at(0, 600, true)),
    ]
    // The part inside goes along with the frame, so `b` shifts by as much.
    expect(run(list)).toEqual([0, 10, 450, 0])
  })
})

test('a note turned into code stays in its group', () => {
  expect(groupOf(conversionOf(note('a', 'g'))!.node)).toBe('g')
})

import { expect, test } from 'vitest'
import { restacked } from '@/canvas/order'
import type { AppNode } from '@/canvas/types'

const node = (id: string, type = 'sticky', extra: object = {}) =>
  ({ id, type, position: { x: 0, y: 0 }, data: {}, ...extra }) as unknown as AppNode
const picked = { selected: true }
const ids = (nodes: AppNode[]) => nodes.map((n) => n.id).join('')

test('the selected go over or under the rest in their own order, frames stay below', () => {
  const nodes = [
    node('f', 'frame'),
    node('a', 'sticky', picked),
    node('b'),
    node('c', 'shape', picked),
    node('d'),
  ]
  expect(ids(restacked(nodes, 'front'))).toBe('fbdac')
  expect(ids(restacked(nodes, 'back'))).toBe('facbd')
})

test('a frame moves among frames, reminders stay on top', () => {
  const nodes = [node('f', 'frame', picked), node('g', 'frame'), node('a'), node('t', 'timer')]
  expect(ids(restacked(nodes, 'front'))).toBe('gfat')
  const note = [node('a', 'sticky', picked), node('b'), node('t', 'timer')]
  expect(ids(restacked(note, 'front'))).toBe('bat')
})

test('locked elements keep their place and nothing to move changes nothing', () => {
  const nodes = [node('a', 'sticky', { ...picked, data: { lock: 'ann' } }), node('b')]
  expect(restacked(nodes, 'front')).toBe(nodes)
  const top = [node('a'), node('b', 'sticky', picked)]
  expect(restacked(top, 'front')).toBe(top)
})

test('an element moves only among those of its own frame, as the board stores it', () => {
  const nodes = [
    node('f', 'frame'),
    node('a', 'sticky', { ...picked, parentId: 'f' }),
    node('b', 'sticky', { parentId: 'f' }),
    node('x'),
  ]
  expect(ids(restacked(nodes, 'front'))).toBe('fbax')
  expect(restacked(restacked(nodes, 'front'), 'front').map((n) => n.id)).toEqual([
    'f',
    'b',
    'a',
    'x',
  ])
})

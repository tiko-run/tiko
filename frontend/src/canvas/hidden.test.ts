import { expect, test } from 'vitest'
import { reparent } from '@/canvas/frames'
import { asHidden, hiddenIds, hiddenWithEdges, visibleId, withHidden } from '@/canvas/hidden'
import type { AppEdge, AppNode } from '@/canvas/types'
import { buildIndex } from '@/search/index'
import { voteElements } from '@/voting/useVoting'

const node = (id: string, type: string, data: object = {}, extra: object = {}) =>
  ({
    id,
    type,
    position: { x: 0, y: 0 },
    width: 100,
    height: 100,
    data,
    ...extra,
  }) as unknown as AppNode
const board = (hidden = true) => [
  node(
    'f',
    'frame',
    { title: 'Went well', ...(hidden && { hidden }) },
    { width: 400, height: 400 },
  ),
  node('a', 'sticky', { text: 'secret plan' }, { parentId: 'f' }),
  node('t', 'timer', { note: 'secret call' }, { parentId: 'a' }),
  node('b', 'sticky', { text: 'open plan' }),
  node('end', 'anchor'),
]
const edge = (id: string, source: string, target: string) => ({ id, source, target }) as AppEdge

test('a hidden frame takes along what it holds, the reminders on it, arrows and their loose ends', () => {
  const nodes = board()
  expect([...hiddenIds(nodes)]).toEqual(['a', 't'])
  const gone = hiddenWithEdges(
    nodes,
    [edge('1', 'a', 'b'), edge('2', 'a', 'end'), edge('3', 'b', 'f')],
    hiddenIds(nodes),
  )
  expect([...gone.edges]).toEqual(['1', '2'])
  expect([...gone.nodes]).toEqual(['a', 't', 'end'])
  expect(hiddenIds(board(false)).size).toBe(0)
})

test('search finds the frame and not the words it hides', () => {
  const texts = buildIndex(board(), {}).map((e) => e.text)
  expect(texts).toEqual(['Went well', 'open plan'])
  expect(visibleId(board(), 't')).toBe('f')
  expect(visibleId(board(), 'b')).toBe('b')
})

test('a drop on a hidden frame stays outside it, and a vote does not take what it hides', () => {
  const nodes = board()
  expect(reparent(nodes, ['b']).find((n) => n.id === 'b')?.parentId).toBeUndefined()
  expect(reparent(board(false), ['b']).find((n) => n.id === 'b')?.parentId).toBe('f')
  expect(voteElements(nodes.map((n) => ({ ...n, selected: n.id === 'f' })))).toEqual([])
})

test('showing leaves no trace in the data, and a drawn node handed back loses its mark', () => {
  const shown = withHidden(board(), ['f'], false)[0]
  expect('hidden' in shown.data).toBe(false)
  const [, a] = board()
  const drawn = asHidden(a, true)
  expect(drawn.hidden).toBe(true)
  expect(asHidden(a, true)).toBe(drawn)
  expect('hidden' in asHidden(drawn, false)).toBe(false)
})

import { beforeEach, describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import type { AppEdge, AppNode } from '@/canvas/types'
import { LOCAL, LiveBinding } from '@/live/binding'

/** A tab without React: canvas state, a binding and the pull a remote change schedules. */
class Tab {
  doc = new Y.Doc()
  nodes: AppNode[] = []
  edges: AppEdge[] = []
  remoteChanges = 0
  live = new LiveBinding(this.doc, () => this.remoteChanges++)
  history = new Y.UndoManager([this.live.nodes, this.live.edges], {
    trackedOrigins: new Set([LOCAL]),
    captureTimeout: 0,
  })

  /** A change on the canvas, committed. */
  set(nodes: AppNode[], edges: AppEdge[] = this.edges) {
    this.nodes = nodes
    this.edges = edges
    this.live.push(this.nodes, this.edges)
  }

  /** The frame after remote changes arrived. */
  pull() {
    this.set(this.live.pullNodes(this.nodes), this.live.pullEdges(this.edges))
  }

  ids() {
    return this.nodes.map((node) => node.id)
  }
}

const sticky = (id: string, extra: Partial<AppNode> = {}): AppNode =>
  ({
    id,
    type: 'sticky',
    position: { x: 0, y: 0 },
    data: { text: id, color: 'yellow' },
    ...extra,
  }) as AppNode

const frame = (id: string): AppNode =>
  ({ id, type: 'frame', position: { x: 100, y: 100 }, data: { title: '' } }) as AppNode

function sync(...tabs: Tab[]) {
  for (const from of tabs) {
    for (const to of tabs) {
      if (from !== to) Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc), 'remote')
    }
  }
  for (const tab of tabs) tab.pull()
}

let ann: Tab
let bob: Tab

beforeEach(() => {
  // The board was made by someone else, so nothing on it is in Ann's or Bob's undo history.
  const owner = new Tab()
  owner.set([sticky('a'), sticky('b')])
  ann = new Tab()
  bob = new Tab()
  sync(owner, ann, bob)
})

test('an added node reaches the other tab', () => {
  expect(bob.ids()).toEqual(['a', 'b'])
  bob.set([...bob.nodes, sticky('c')])
  sync(ann, bob)
  expect(ann.ids()).toEqual(['a', 'b', 'c'])
})

test('changes to different fields of one node both stay', () => {
  ann.set(ann.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 50, y: 60 } } : n)))
  bob.set(
    bob.nodes.map((n) =>
      n.id === 'a' ? ({ ...n, data: { ...n.data, text: 'hi' } } as AppNode) : n,
    ),
  )
  sync(ann, bob)
  for (const tab of [ann, bob]) {
    expect(tab.nodes[0]).toMatchObject({ position: { x: 50, y: 60 }, data: { text: 'hi' } })
  }
})

test('the same field changed by both ends with one value everywhere', () => {
  ann.set(ann.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 1, y: 1 } } : n)))
  bob.set(bob.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 2, y: 2 } } : n)))
  sync(ann, bob)
  expect(ann.nodes[0].position).toEqual(bob.nodes[0].position)
})

test('a remote change keeps the node selected and leaves untouched nodes as they were', () => {
  const [a, b] = bob.nodes
  bob.set([{ ...a, selected: true }, b])
  ann.set(ann.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 9, y: 9 } } : n)))
  sync(ann, bob)
  expect(bob.nodes[0]).toMatchObject({ selected: true, position: { x: 9, y: 9 } })
  expect(bob.nodes[1]).toBe(b)
})

test('a pull with nothing new returns the same arrays', () => {
  expect(ann.live.pullNodes(ann.nodes)).toBe(ann.nodes)
  expect(ann.live.pullEdges(ann.edges)).toBe(ann.edges)
})

test('a deletion reaches the other tab and is not undone by its next change', () => {
  ann.set(ann.nodes.filter((n) => n.id !== 'a'))
  Y.applyUpdate(bob.doc, Y.encodeStateAsUpdate(ann.doc), 'remote')
  // Bob commits something unrelated before his canvas has taken the deletion in.
  bob.set(bob.nodes.map((n) => (n.id === 'b' ? { ...n, selected: true } : n)))
  sync(ann, bob)
  expect(ann.ids()).toEqual(['b'])
  expect(bob.ids()).toEqual(['b'])
})

test('a change that has not been pulled yet is not written back', () => {
  ann.set(ann.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 7, y: 7 } } : n)))
  Y.applyUpdate(bob.doc, Y.encodeStateAsUpdate(ann.doc), 'remote')
  // Bob edits another field of the same node while Ann's move is still on its way in.
  bob.set(
    bob.nodes.map((n) =>
      n.id === 'a' ? ({ ...n, data: { ...n.data, text: 'x' } } as AppNode) : n,
    ),
  )
  sync(ann, bob)
  expect(ann.nodes[0]).toMatchObject({ position: { x: 7, y: 7 }, data: { text: 'x' } })
  expect(bob.nodes[0]).toMatchObject({ position: { x: 7, y: 7 }, data: { text: 'x' } })
})

test('a drag is written once, on the drop, and a dragged node is not moved by others', () => {
  const updates: Uint8Array[] = []
  bob.doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin === LOCAL) updates.push(update)
  })
  for (const x of [10, 20, 30]) {
    bob.set(
      bob.nodes.map((n) => (n.id === 'a' ? { ...n, dragging: true, position: { x, y: 0 } } : n)),
    )
  }
  expect(updates).toHaveLength(0)
  ann.set(ann.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: -5, y: -5 } } : n)))
  Y.applyUpdate(bob.doc, Y.encodeStateAsUpdate(ann.doc), 'remote')
  bob.pull()
  expect(bob.nodes[0].position).toEqual({ x: 30, y: 0 })
  bob.set(bob.nodes.map((n) => (n.id === 'a' ? { ...n, dragging: false } : n)))
  expect(updates).toHaveLength(1)
  sync(ann, bob)
  expect(ann.nodes[0].position).toEqual({ x: 30, y: 0 })
})

test('a node whose frame is gone is hidden, not deleted, and comes back repaired', () => {
  ann.set([frame('f'), sticky('a'), sticky('b')])
  sync(ann, bob)
  ann.set(ann.nodes.filter((n) => n.id !== 'f'))
  bob.set(bob.nodes.map((n) => (n.id === 'a' ? { ...n, parentId: 'f' } : n)))
  sync(ann, bob)
  expect(ann.ids()).toEqual(['b'])
  expect(bob.ids()).toEqual(['b'])
  expect(ann.live.nodes.has('a')).toBe(true)
  // The server's repair: the node becomes top-level at its absolute position.
  const server = new Y.Doc()
  Y.applyUpdate(server, Y.encodeStateAsUpdate(ann.doc))
  server.getMap<Y.Map<unknown>>('nodes').get('a')!.set('place', { x: 100, y: 100 })
  for (const tab of [ann, bob]) Y.applyUpdate(tab.doc, Y.encodeStateAsUpdate(server), 'remote')
  sync(ann, bob)
  expect(ann.ids().sort()).toEqual(['a', 'b'])
  expect(bob.nodes.find((n) => n.id === 'a')).toMatchObject({ position: { x: 100, y: 100 } })
  expect(bob.nodes.find((n) => n.id === 'a')?.parentId).toBeUndefined()
})

test('arrows follow their nodes', () => {
  ann.set(ann.nodes, [{ id: 'e', source: 'a', target: 'b', sourceHandle: 'right' }])
  sync(ann, bob)
  expect(bob.edges).toEqual([{ id: 'e', source: 'a', target: 'b', sourceHandle: 'right' }])
  bob.set(bob.nodes, [])
  sync(ann, bob)
  expect(ann.edges).toEqual([])
})

test('an arrow label reaches the other tab, changes, goes, and undo brings it back', () => {
  const arrow = { id: 'e', source: 'a', target: 'b' }
  ann.set(ann.nodes, [arrow])
  sync(ann, bob)
  bob.set(bob.nodes, [{ ...arrow, data: { label: { text: 'waits', at: 0.3 } } }])
  sync(ann, bob)
  expect(ann.edges[0].data).toEqual({ label: { text: 'waits', at: 0.3 } })
  ann.set(ann.nodes, [{ ...ann.edges[0], data: { label: { text: 'waits for API', at: 0.3 } } }])
  sync(ann, bob)
  expect(bob.edges[0].data?.label?.text).toBe('waits for API')
  bob.set(bob.nodes, [{ ...bob.edges[0], data: {} }])
  sync(ann, bob)
  expect(ann.edges[0].data?.label).toBeUndefined()
  expect(bob.live.edges.get('e')).toEqual({ source: 'a', target: 'b' })
  bob.history.undo()
  sync(ann, bob)
  expect(ann.edges[0].data?.label?.text).toBe('waits for API')
})

describe('a pulled value is not written back over a newer one', () => {
  // The document changes again between a frame's pull and the push that follows it.
  function pullThenPush(edit: () => void) {
    Y.applyUpdate(ann.doc, Y.encodeStateAsUpdate(bob.doc), 'remote')
    ann.nodes = ann.live.pullNodes(ann.nodes)
    ann.edges = ann.live.pullEdges(ann.edges)
    edit()
    Y.applyUpdate(ann.doc, Y.encodeStateAsUpdate(bob.doc), 'remote')
    ann.live.push(ann.nodes, ann.edges)
    sync(ann, bob)
  }
  const label = (tab: Tab, id: string) => tab.edges.find((e) => e.id === id)?.data?.label?.text
  const x = (tab: Tab, id: string) => tab.nodes.find((n) => n.id === id)?.position.x

  test('an arrow', () => {
    const arrow = { id: 'e', source: 'a', target: 'b' }
    ann.set(ann.nodes, [arrow])
    sync(ann, bob)
    bob.set(bob.nodes, [{ ...arrow, data: { label: { text: 'one' } } }])
    pullThenPush(() => bob.set(bob.nodes, [{ ...arrow, data: { label: { text: 'two' } } }]))
    expect([label(ann, 'e'), label(bob, 'e')]).toEqual(['two', 'two'])
  })

  test('a new arrow', () => {
    bob.set(bob.nodes, [{ id: 'f', source: 'a', target: 'b' }])
    pullThenPush(() =>
      bob.set(bob.nodes, [{ id: 'f', source: 'a', target: 'b', data: { label: { text: 'two' } } }]),
    )
    expect([label(ann, 'f'), label(bob, 'f')]).toEqual(['two', 'two'])
  })

  test('a node', () => {
    const move = (to: number) =>
      bob.set(bob.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: to, y: 0 } } : n)))
    move(10)
    pullThenPush(() => move(20))
    expect([x(ann, 'a'), x(bob, 'a')]).toEqual([20, 20])
  })

  test('a new node', () => {
    bob.set([...bob.nodes, sticky('c')])
    pullThenPush(() =>
      bob.set(bob.nodes.map((n) => (n.id === 'c' ? { ...n, position: { x: 20, y: 0 } } : n))),
    )
    expect([x(ann, 'c'), x(bob, 'c')]).toEqual([20, 20])
  })

  test('a pull whose result never reached the canvas does not hide a later edit', () => {
    const move = (tab: Tab, to: number) =>
      tab.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: to, y: 0 } } : n))
    bob.set(move(bob, 10))
    Y.applyUpdate(ann.doc, Y.encodeStateAsUpdate(bob.doc), 'remote')
    ann.live.pullNodes(ann.nodes)
    bob.set(move(bob, 0))
    sync(ann, bob)
    ann.set(move(ann, 10))
    sync(ann, bob)
    expect([x(ann, 'a'), x(bob, 'a')]).toEqual([10, 10])
  })

  test('a local edit after the pull still goes out', () => {
    const arrow = { id: 'e', source: 'a', target: 'b' }
    ann.set(ann.nodes, [arrow])
    sync(ann, bob)
    bob.set(bob.nodes, [{ ...arrow, data: { label: { text: 'one' } } }])
    pullThenPush(() => {
      ann.edges = [{ ...arrow, data: { label: { text: 'mine' } } }]
    })
    expect([label(ann, 'e'), label(bob, 'e')]).toEqual(['mine', 'mine'])
  })
})

test.each([{ label: { text: {} } }, { label: 'x' }, { label: { text: 'ok', at: 7 } }, null])(
  'a broken label from another tab is left out instead of breaking this one: %j',
  (data) => {
    ann.set(ann.nodes, [{ id: 'e', source: 'a', target: 'b' }])
    sync(ann, bob)
    ann.doc.transact(() => ann.live.edges.set('e', { source: 'a', target: 'b', data } as never))
    sync(ann, bob)
    expect(bob.edges).toEqual([{ id: 'e', source: 'a', target: 'b' }])
  },
)

test('stacking: a node raised to the top is on top for everyone', () => {
  const [a, b] = ann.nodes
  ann.set([b, a])
  sync(ann, bob)
  expect(bob.ids()).toEqual(['b', 'a'])
  bob.set([...bob.nodes, sticky('c')])
  sync(ann, bob)
  expect(ann.ids()).toEqual(['b', 'a', 'c'])
})

test('children stay after their frame for everyone', () => {
  ann.set([sticky('a'), frame('f'), sticky('in', { parentId: 'f' }), sticky('b')])
  sync(ann, bob)
  expect(bob.ids()).toEqual(['a', 'f', 'in', 'b'])
})

test('a viewer pulls and never writes', () => {
  const carl = new Tab()
  carl.live.canWrite = false
  sync(ann, carl)
  expect(carl.ids()).toEqual(['a', 'b'])
  const before = Y.encodeStateVector(carl.doc)
  carl.set([sticky('forged')])
  expect(Y.encodeStateVector(carl.doc)).toEqual(before)
  ann.set(ann.nodes.filter((n) => n.id !== 'a'))
  carl.nodes = [sticky('a'), sticky('b')]
  carl.live.reset()
  sync(ann, carl)
  expect(carl.ids()).toEqual(['b'])
})

test('undo reverts only this tab own steps', () => {
  ann.set([...ann.nodes, sticky('mine')])
  bob.set(bob.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 44, y: 44 } } : n)))
  sync(ann, bob)
  ann.history.undo()
  sync(ann, bob)
  expect(ann.ids()).toEqual(['a', 'b'])
  expect(ann.nodes[0].position).toEqual({ x: 44, y: 44 })
  expect(bob.ids()).toEqual(['a', 'b'])
  ann.history.redo()
  sync(ann, bob)
  expect(bob.ids()).toEqual(['a', 'b', 'mine'])
})

test('undo of a change someone else has since deleted does nothing', () => {
  ann.set(ann.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 5, y: 5 } } : n)))
  sync(ann, bob)
  bob.set(bob.nodes.filter((n) => n.id !== 'a'))
  sync(ann, bob)
  ann.history.undo()
  sync(ann, bob)
  expect(ann.ids()).toEqual(['b'])
  expect(bob.ids()).toEqual(['b'])
})

test('the first sync replaces what the tab showed from the saved board', () => {
  const late = new Tab()
  late.nodes = [sticky('stale')]
  Y.applyUpdate(late.doc, Y.encodeStateAsUpdate(ann.doc), 'remote')
  late.nodes = late.live.reset().nodes
  late.live.push(late.nodes, late.edges)
  expect(late.ids()).toEqual(['a', 'b'])
  sync(ann, late)
  expect(ann.ids()).toEqual(['a', 'b'])
})

test('edits made offline on both sides merge with nothing doubled and nothing lost', () => {
  // Neither tab hears the other until the end, as after a dropped connection.
  ann.set([
    ...ann.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 70, y: 70 } } : n)),
    sticky('ann-offline'),
  ])
  ann.set(ann.nodes, [{ id: 'e1', source: 'a', target: 'ann-offline' }])
  bob.set([...bob.nodes, sticky('bob-meanwhile')])
  bob.set(bob.nodes.filter((n) => n.id !== 'b'))
  sync(ann, bob)
  for (const tab of [ann, bob]) {
    expect(tab.ids().sort()).toEqual(['a', 'ann-offline', 'bob-meanwhile'])
    expect(tab.nodes.find((n) => n.id === 'a')?.position).toEqual({ x: 70, y: 70 })
    expect(tab.edges.map((edge) => edge.id)).toEqual(['e1'])
  }
})

test('a patch outside the undo history stays when the edit before it is undone', () => {
  const picture = {
    id: 'p',
    type: 'image',
    position: { x: 0, y: 0 },
    data: { w: 10, h: 10, color: '#000000' },
  } as AppNode
  ann.set([...ann.nodes, picture])
  ann.history.stopCapturing()
  ann.set(ann.nodes.map((n) => (n.id === 'a' ? { ...n, position: { x: 50, y: 0 } } : n)))
  ann.history.stopCapturing()
  expect(ann.live.patchData('p', { file: 'f'.repeat(32) })).toBe(true)
  ann.pull()
  ann.history.undo()
  ann.pull()
  expect(ann.nodes.find((n) => n.id === 'a')?.position.x).toBe(0)
  const data = ann.nodes.find((n) => n.id === 'p')?.data as { file?: string } | undefined
  expect(data?.file).toBe('f'.repeat(32))
  expect(ann.live.patchData('gone', { file: 'x' })).toBe(false)
})

test('a patch can clear a field of the data', () => {
  const picture = {
    id: 'q',
    type: 'image',
    position: { x: 0, y: 0 },
    data: { w: 10, h: 10, color: '#000000', since: '2026-11-08T00:00:00Z' },
  } as AppNode
  ann.set([...ann.nodes, picture])
  ann.live.patchData('q', { file: 'e'.repeat(32), since: undefined })
  ann.pull()
  sync(ann, bob)
  for (const tab of [ann, bob]) {
    const data = tab.nodes.find((n) => n.id === 'q')?.data as Record<string, unknown> | undefined
    expect(data && 'since' in data).toBe(false)
    expect(data?.file).toBe('e'.repeat(32))
  }
})

test('an element sent to the back writes its own order and no other', () => {
  ann.set(['a', 'b', 'c', 'd'].map((id) => sticky(id)))
  ann.pull()
  const orders = () =>
    Object.fromEntries(
      ann.nodes.map((n) => [
        n.id,
        (ann.doc.getMap('nodes').get(n.id) as Y.Map<unknown>).get('order'),
      ]),
    )
  const before = orders()
  ann.set([ann.nodes[3], ...ann.nodes.slice(0, 3)])
  const { d: _was, ...rest } = before
  const { d: now, ...kept } = orders()
  expect(kept).toEqual(rest)
  expect(now as number).toBeLessThan(before.a as number)
  sync(ann, bob)
  expect(bob.nodes.map((n) => n.id)).toEqual(['d', 'a', 'b', 'c'])
})

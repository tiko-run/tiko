import { fireEvent, render, screen } from '@testing-library/react'
import { ReactFlow, ReactFlowProvider, useReactFlow, type NodeProps } from '@xyflow/react'
import { Toaster } from 'sonner'
import { expect, test } from 'vitest'
import { movers } from '@/canvas/align'
import { cloneSnippet, copySelection } from '@/canvas/clipboard'
import {
  asLocked,
  lockable,
  lockOf,
  undeletable,
  withLock,
  withLockedView,
  withoutLockedParents,
} from '@/canvas/lock'
import { EditableText } from '@/canvas/nodes/EditableText'
import { LockedContext, ReadOnlyContext, useReadOnly } from '@/canvas/readonly'
import type { AppNode } from '@/canvas/types'

const note = (id: string, extra: object = {}, data: object = {}) =>
  ({
    id,
    type: 'sticky',
    position: { x: 0, y: 0 },
    selected: true,
    data: { text: id, color: 'yellow', ...data },
    ...extra,
  }) as AppNode
const frame = (id: string, data: object = {}, selected = true) =>
  ({
    id,
    type: 'frame',
    position: { x: 0, y: 0 },
    selected,
    data: { title: '', ...data },
  }) as AppNode

test('locking takes the selected elements, and keeps who locked one already', () => {
  const nodes = [note('a'), note('b', { selected: false }), note('c', {}, { lock: 'bob' })]
  expect(withLock(nodes, 'ann').map(lockOf)).toEqual(['ann', undefined, 'bob'])
  const free = withLock(nodes, null)
  expect(free.map(lockOf)).toEqual([undefined, undefined, undefined])
  // Gone, not undefined: the document drops the field.
  expect('lock' in free[2].data).toBe(false)
})

test('reminders, arrow ends and a picture on its way are not locked', () => {
  const of = (type: string, data: object = {}) => note('x', { type }, data)
  expect(lockable(of('timer'))).toBe(false)
  expect(lockable(of('anchor'))).toBe(false)
  expect(lockable(of('image'))).toBe(false)
  expect(lockable(of('image', { file: 'f' }))).toBe(true)
  expect(lockable(of('image', { sticker: '1f44d' }))).toBe(true)
  expect(lockable(of('module'))).toBe(true)
})

test('a locked element and the frame around it are not deleted', () => {
  const nodes = [frame('f'), note('a', { parentId: 'f' }, { lock: 'ann' }), note('b')]
  expect([...undeletable(nodes)].sort()).toEqual(['a', 'f'])
})

test('a locked element takes no drag and keeps one identity between renders', () => {
  const node = note('a', {}, { lock: 'ann' })
  expect(asLocked(node)).toMatchObject({ draggable: false, className: 'locked' })
  expect(asLocked(node)).toBe(asLocked(node))
  const free = note('b')
  expect(asLocked(free)).toBe(free)
})

test('a node handed back as it was drawn loses the marks of a lock taken off since', () => {
  const back = { ...asLocked(note('a', {}, { lock: 'ann' })), deletable: false } as AppNode
  const [free] = withLock([back], null)
  const shown = asLocked(free)
  expect(shown.className).toBeUndefined()
  expect('draggable' in shown || 'deletable' in shown).toBe(false)
  // Locked still, it is marked once.
  expect(asLocked(back).className).toBe('locked')
})

test('align leaves locked elements out, and moves what sits in a locked frame', () => {
  const nodes = [
    frame('f', { lock: 'ann' }),
    note('in', { parentId: 'f' }),
    note('fixed', {}, { lock: 'ann' }),
    note('free'),
  ]
  expect(movers(nodes).map((n) => n.id)).toEqual(['in', 'free'])
})

test('a copy starts unlocked', () => {
  const snippet = copySelection([note('a', {}, { lock: 'ann' })], [], {})!
  expect(cloneSnippet(snippet, { x: 0, y: 0 }).nodes.map(lockOf)).toEqual([undefined])
})

test('a locked element hides its own editing controls', () => {
  const View = withLockedView(() => <p>{useReadOnly() ? 'fixed' : 'free'}</p>)
  const props = (data: object) => ({ data }) as unknown as NodeProps
  const show = (data: object, viewer = false) => (
    <ReactFlowProvider>
      <ReadOnlyContext.Provider value={viewer}>
        <View {...props(data)} />
      </ReadOnlyContext.Provider>
    </ReactFlowProvider>
  )
  const { container, rerender } = render(show({ lock: 'ann' }))
  expect(screen.getByText('fixed')).toBeTruthy()
  expect(container.querySelector('.lock-badge')).toBeTruthy()
  rerender(show({ lock: 'ann' }, true))
  expect(container.querySelector('.lock-badge')).toBeNull()
  rerender(show({}))
  expect(screen.getByText('free')).toBeTruthy()
  expect(container.querySelector('.lock-badge')).toBeNull()
})

test('a frame around a locked element is marked once and unmarked when it is free', () => {
  const f = frame('f')
  expect(asLocked(f, true)).toMatchObject({ deletable: false })
  expect(asLocked(f, true)).toBe(asLocked(f, true))
  expect(asLocked(f, true).draggable).toBeUndefined()
  expect(asLocked(f)).toBe(f)
})

test('pressing a selected element lets go of its locked frame, so it moves alone', () => {
  const nodes = [frame('f', { lock: 'ann' }), note('a', { parentId: 'f' })]
  expect(withoutLockedParents(nodes, 'a').map((n) => n.selected)).toEqual([false, true])
  const free = [frame('f'), note('a', { parentId: 'f' })]
  expect(withoutLockedParents(free, 'a')).toBe(free)
})

test('a lock set while someone types closes the editor and offers the text', () => {
  const wrap = (locked: boolean) => (
    <ReactFlowProvider>
      <Toaster />
      <LockedContext.Provider value={locked}>
        <EditableText nodeId="a" value="old" field="text" maxLength={99} placeholder="Note" />
      </LockedContext.Provider>
    </ReactFlowProvider>
  )
  const { rerender } = render(wrap(false))
  fireEvent.doubleClick(screen.getByText('old'))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'new words' } })
  rerender(wrap(true))
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByText('old')).toBeTruthy()
  return screen.findByText('Copy text')
})

test('a plain field that goes without a blur, as with its frame hidden, keeps what was typed', () => {
  let stored: unknown
  function Reader() {
    const { getNode, updateNodeData } = useReactFlow()
    return (
      <>
        <button onClick={() => (stored = getNode('a')?.data.text)}>read</button>
        <button onClick={() => updateNodeData('a', { text: 'theirs' })}>rename</button>
      </>
    )
  }
  const ui = (value: string, shown = true) => (
    <ReactFlowProvider>
      <ReactFlow defaultNodes={[note('a')]} />
      <Reader />
      {shown && (
        <EditableText nodeId="a" value={value} field="text" maxLength={100} placeholder="Note" />
      )}
    </ReactFlowProvider>
  )
  const first = render(ui('a'))
  fireEvent.doubleClick(screen.getAllByText('a').at(-1)!)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'typed' } })
  first.rerender(ui('a', false))
  fireEvent.click(screen.getByText('read'))
  expect(stored).toBe('typed')
  first.unmount()

  // Opened and left alone while someone else changed the words: theirs stay.
  const second = render(ui('a'))
  fireEvent.doubleClick(screen.getAllByText('a').at(-1)!)
  fireEvent.click(screen.getByText('rename'))
  second.rerender(ui('theirs'))
  second.rerender(ui('theirs', false))
  fireEvent.click(screen.getByText('read'))
  expect(stored).toBe('theirs')
})

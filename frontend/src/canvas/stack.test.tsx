import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, expect, test, vi } from 'vitest'
import { useStackPull } from '@/canvas/stack'

beforeAll(() => {
  window.PointerEvent ??= class extends MouseEvent {
    pointerId: number
    isPrimary: boolean
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init)
      this.pointerId = init.pointerId ?? 0
      this.isPrimary = init.isPrimary ?? false
    }
  } as unknown as typeof PointerEvent
})

function setup() {
  const onPull = vi.fn()
  const onNode = vi.fn()
  function Board({ enabled = true }) {
    const { pulled, ...handlers } = useStackPull(enabled, onPull)
    const stack = (id: string, extra = '') => (
      <div className={`react-flow__node ${extra}`} data-id={id} onMouseDown={onNode}>
        <div className="sticky-stack">{id}</div>
      </div>
    )
    return (
      <div {...handlers}>
        {stack('free')}
        {stack('picked', 'selected')}
        {stack('fixed', 'selected locked')}
        {pulled && <p>in hand</p>}
      </div>
    )
  }
  const view = render(<Board />)
  const lose = () => view.rerender(<Board enabled={false} />)
  return { onPull, onNode, lose, unmount: view.unmount }
}

const base = { pointerId: 1, isPrimary: true, button: 0, buttons: 1 }
const drag = (text: string, extra: object = {}) => {
  const from = screen.getByText(text)
  fireEvent.pointerDown(from, { ...base, clientX: 10, clientY: 10, ...extra })
  fireEvent.mouseDown(from, { button: 0 })
  act(
    () =>
      void window.dispatchEvent(
        new PointerEvent('pointermove', { ...base, clientX: 90, clientY: 40 }),
      ),
  )
}
const drop = () =>
  act(
    () =>
      void window.dispatchEvent(
        new PointerEvent('pointerup', { ...base, clientX: 90, clientY: 40 }),
      ),
  )

test('a drag takes a note off the stack and leaves the stack in place', () => {
  const { onPull, onNode } = setup()
  drag('free')
  expect(screen.getByText('in hand')).toBeInTheDocument()
  drop()
  expect(onPull).toHaveBeenCalledExactlyOnceWith({ id: 'free', at: { x: 90, y: 40 } })
  expect(onNode).not.toHaveBeenCalled()
  expect(screen.queryByText('in hand')).toBeNull()
})

test('a selected stack moves, a locked one gives notes even when selected', () => {
  const { onPull, onNode } = setup()
  drag('picked')
  drop()
  expect(onPull).not.toHaveBeenCalled()
  expect(onNode).toHaveBeenCalledOnce()
  drag('fixed')
  drop()
  expect(onPull).toHaveBeenCalledOnce()
})

test('Escape puts the note back; Shift and Alt pull nothing', () => {
  const { onPull } = setup()
  drag('free')
  fireEvent.keyDown(window, { key: 'Escape' })
  drop()
  drag('free', { shiftKey: true })
  drop()
  drag('free', { altKey: true })
  drop()
  expect(onPull).not.toHaveBeenCalled()
})

test('a pull ends with the right to edit, and with the board', () => {
  const { onPull, lose } = setup()
  drag('free')
  lose()
  expect(screen.queryByText('in hand')).toBeNull()
  drop()
  cleanup()
  const second = setup()
  drag('free')
  second.unmount()
  drop()
  expect(onPull).not.toHaveBeenCalled()
  expect(second.onPull).not.toHaveBeenCalled()
})

test('with Space held a drag from a stack is left to the board', () => {
  const { onPull, onNode } = setup()
  fireEvent.keyDown(document, { key: ' ', code: 'Space' })
  drag('free')
  drop()
  fireEvent.keyUp(document, { key: ' ', code: 'Space' })
  expect(onPull).not.toHaveBeenCalled()
  expect(onNode).toHaveBeenCalledOnce()
})

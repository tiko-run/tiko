import { act, fireEvent, render, screen } from '@testing-library/react'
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
  function Board() {
    const { pulled, ...handlers } = useStackPull(true, onPull)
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
  render(<Board />)
  return { onPull, onNode }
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

import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, expect, test, vi } from 'vitest'
import { useBoxDrag } from '@/canvas/useBoxDrag'

beforeAll(() => {
  // jsdom has no PointerEvent; a mouse event with the pointer's fields stands in for it.
  window.PointerEvent ??= class extends MouseEvent {
    pointerId: number
    pointerType: string
    isPrimary: boolean
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init)
      this.pointerId = init.pointerId ?? 0
      this.pointerType = init.pointerType ?? ''
      this.isPrimary = init.isPrimary ?? false
    }
  } as unknown as typeof PointerEvent
})

function setup() {
  const onPane = vi.fn()
  const onNode = vi.fn()
  function Board() {
    const drag = useBoxDrag(true)
    return (
      <div {...drag}>
        <div
          className="react-flow__pane"
          onPointerDown={(e) => e.target === e.currentTarget && onPane(e.clientX, e.clientY)}
        >
          <div className="react-flow__node locked">
            <p>note</p>
            <a href="#x">link</a>
          </div>
          <div className="react-flow__node">free</div>
          <div className="react-flow__node react-flow__node-frame" onMouseDown={onNode}>
            <p className="frame-title">title</p>
            <p>inside</p>
          </div>
          <div className="react-flow__node react-flow__node-frame selected" onMouseDown={onNode}>
            picked
          </div>
        </div>
      </div>
    )
  }
  render(<Board />)
  return Object.assign(onPane, { onNode })
}

const drag = (from: Element, to: number, extra: object = {}) => {
  const base = { pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: 1 }
  fireEvent.pointerDown(from, { ...base, clientX: 10, clientY: 10, ...extra })
  fireEvent.mouseDown(from, { button: 0 })
  fireEvent.pointerMove(from, { ...base, clientX: to, clientY: 10, ...extra })
}

test('a drag from a locked element starts the box where the press was', () => {
  const onPane = setup()
  drag(screen.getByText('note'), 40)
  expect(onPane).toHaveBeenCalledExactlyOnceWith(10, 10)
})

test('a click, a link, a free element, Shift and a finger start none', () => {
  const onPane = setup()
  drag(screen.getByText('note'), 11)
  drag(screen.getByText('link'), 40)
  drag(screen.getByText('free'), 40)
  drag(screen.getByText('note'), 40, { shiftKey: true })
  drag(screen.getByText('note'), 40, { pointerType: 'touch' })
  expect(onPane).not.toHaveBeenCalled()
})

test('a drag inside a frame starts the box and leaves the frame in place', () => {
  const onPane = setup()
  drag(screen.getByText('inside'), 40)
  expect(onPane).toHaveBeenCalledExactlyOnceWith(10, 10)
  expect(onPane.onNode).not.toHaveBeenCalled()
})

test('a frame moves by its title, once selected by any spot, and with Alt as a copy', () => {
  const onPane = setup()
  drag(screen.getByText('title'), 40)
  drag(screen.getByText('picked'), 40)
  drag(screen.getByText('inside'), 40, { altKey: true })
  expect(onPane).not.toHaveBeenCalled()
  expect(onPane.onNode).toHaveBeenCalledTimes(3)
})

test('with Space held a press inside a frame reaches the board, which pans', () => {
  const onPane = setup()
  fireEvent.keyDown(document, { key: ' ', code: 'Space' })
  drag(screen.getByText('inside'), 40)
  fireEvent.keyUp(document, { key: ' ', code: 'Space' })
  expect(onPane.onNode).toHaveBeenCalledOnce()
  expect(onPane).not.toHaveBeenCalled()
})

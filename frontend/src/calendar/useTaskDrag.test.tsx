import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Task } from '@/api/tasks'
import { useTaskDrag } from '@/calendar/useTaskDrag'
import type { Span } from '@/modules/gantt/timeline'

const task = { source: 'jira', key: 'DEV-1' } as Task
const opened = vi.fn()

/** Days are 100 px wide; the task starts on day 1. */
function Days({ onPlan }: { onPlan: (task: Task, days: Span) => void }) {
  const root = useRef<HTMLDivElement>(null)
  const { drag, press, wasDrag } = useTaskDrag(root, onPlan)
  return (
    <div ref={root}>
      {[0, 1, 2, 3, 4].map((day) => (
        <div key={day} data-day={day} data-testid={`day-${day}`} />
      ))}
      <button
        onPointerDown={(e) => press(e, { task, grip: 'move', span: { start: 1, end: 1 }, lane: 0 })}
        onClick={() => !wasDrag() && opened()}
      >
        {drag ? `to ${drag.start}` : 'still'}
      </button>
    </div>
  )
}

const pointer = (type: string, target: EventTarget, x: number, pointerId = 1) =>
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 5, pointerId }),
    )
  })
const bar = () => screen.getByRole('button')

beforeEach(() => {
  vi.useFakeTimers()
  opened.mockClear()
  document.elementsFromPoint = (x) => [screen.getByTestId(`day-${Math.floor(x / 100)}`)]
})
afterEach(() => vi.useRealTimers())

test('a drop is written by the calendar as it is then, not as it was at the press', () => {
  const [before, after] = [vi.fn(), vi.fn()]
  const { rerender } = render(<Days onPlan={before} />)
  pointer('pointerdown', bar(), 150)
  pointer('pointermove', window, 350)
  // Somebody else's edit arrives.
  rerender(<Days onPlan={after} />)
  pointer('pointerup', window, 350)
  expect(before).not.toHaveBeenCalled()
  expect(after).toHaveBeenCalledExactlyOnceWith(task, { start: 3, end: 3 })
})

test('another finger neither moves the task nor drops it, and leaves nothing behind', () => {
  const onPlan = vi.fn()
  render(<Days onPlan={onPlan} />)
  pointer('pointerdown', bar(), 150)
  pointer('pointerdown', bar(), 150, 2)
  pointer('pointermove', window, 450, 2)
  pointer('pointerup', window, 450, 2)
  expect(bar().textContent).toBe('still')
  expect(onPlan).not.toHaveBeenCalled()
  pointer('pointermove', window, 250)
  pointer('pointerup', window, 250)
  pointer('pointerup', window, 450, 2)
  expect(onPlan).toHaveBeenCalledExactlyOnceWith(task, { start: 2, end: 2 })
})

test('Esc puts the task back; that release does not open it, the next click does', () => {
  const onPlan = vi.fn()
  render(<Days onPlan={onPlan} />)
  pointer('pointerdown', bar(), 150)
  pointer('pointermove', window, 350)
  expect(bar().textContent).toBe('to 3')
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(bar().textContent).toBe('still')
  pointer('pointermove', window, 450)
  pointer('pointerup', window, 450)
  fireEvent.click(bar())
  expect(opened).not.toHaveBeenCalled()
  act(() => void vi.runAllTimers())
  fireEvent.click(bar())
  expect(opened).toHaveBeenCalledOnce()
  expect(onPlan).not.toHaveBeenCalled()
})

import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Tooltips } from './Tooltips'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

test('a title is shown by us, and is back once the pointer leaves', () => {
  render(
    <>
      <button type="button" title="Undo">
        <span>U</span>
      </button>
      <button type="button" title="Redo">
        R
      </button>
      <p>Text</p>
      <Tooltips />
    </>,
  )
  const [undo, redo] = screen.getAllByRole('button')
  fireEvent.pointerOver(screen.getByText('U'))
  // The browser must find nothing to show.
  expect(undo).not.toHaveAttribute('title')
  expect(screen.queryByRole('tooltip')).toBeNull()
  wait(500)
  expect(screen.getByRole('tooltip')).toHaveTextContent('Undo')
  fireEvent.pointerOver(redo)
  expect(undo).toHaveAttribute('title', 'Undo')
  wait(0)
  expect(screen.getByRole('tooltip')).toHaveTextContent('Redo')
  fireEvent.pointerDown(redo)
  expect(screen.queryByRole('tooltip')).toBeNull()
  fireEvent.pointerOver(screen.getByText('Text'))
  expect(redo).toHaveAttribute('title', 'Redo')
})

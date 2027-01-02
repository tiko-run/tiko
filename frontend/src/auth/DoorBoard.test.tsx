import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { DoorBoard } from '@/auth/DoorBoard'

afterEach(() => void vi.useRealTimers())

test('the board leaves after the person comes in, and is not read aloud', () => {
  vi.useFakeTimers()
  const { rerender } = render(<DoorBoard shown />)
  const board = screen.getByTestId('door-board')
  expect(board).toHaveAttribute('aria-hidden', 'true')
  rerender(<DoorBoard shown={false} />)
  expect(board).toHaveAttribute('data-leaving', 'true')
  act(() => void vi.advanceTimersByTime(500))
  expect(screen.queryByTestId('door-board')).toBeNull()
  rerender(<DoorBoard shown />)
  expect(screen.getByTestId('door-board')).not.toHaveAttribute('data-leaving')
})

test('the board stays until what is behind it has loaded', () => {
  vi.useFakeTimers()
  const { rerender } = render(<DoorBoard shown />)
  rerender(<DoorBoard shown={false} waits />)
  act(() => void vi.advanceTimersByTime(5000))
  const board = screen.getByTestId('door-board')
  expect(board).not.toHaveAttribute('data-leaving')
  rerender(<DoorBoard shown={false} />)
  expect(board).toHaveAttribute('data-leaving', 'true')
})

test('someone signed in already never sees it', () => {
  render(<DoorBoard shown={false} waits />)
  expect(screen.queryByTestId('door-board')).toBeNull()
})

import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SnoozeButtons } from './SnoozeButtons'

// Wednesday, 7 Oct 2026, 11:00 local time.
const NOW = new Date(2026, 9, 7, 11, 0).getTime()

beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ['Date'] }))
afterEach(() => void vi.useRealTimers())

function open() {
  const onSnooze = vi.fn()
  render(<SnoozeButtons onSnooze={onSnooze} />)
  fireEvent.click(screen.getByRole('button', { name: 'Later…' }))
  return onSnooze
}

test('a quick snooze counts from now', () => {
  const onSnooze = vi.fn()
  render(<SnoozeButtons onSnooze={onSnooze} />)
  fireEvent.click(screen.getByRole('button', { name: '+10 min' }))
  expect(onSnooze).toHaveBeenCalledWith(NOW + 10 * 60_000)
})

test('a usual moment snoozes at once and closes the picker', () => {
  const onSnooze = open()
  fireEvent.click(screen.getByRole('button', { name: /^Tomorrow morning/ }))
  expect(onSnooze).toHaveBeenCalledWith(new Date(2026, 9, 8, 10).getTime())
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a day from the calendar and a typed time snooze until then', () => {
  const onSnooze = open()
  fireEvent.click(screen.getByRole('button', { name: 'Pick a day and time' }))
  fireEvent.click(screen.getByRole('button', { name: /October 20/ }))
  fireEvent.change(screen.getByLabelText('Time'), { target: { value: '15:30' } })
  expect(screen.getByRole('status')).toHaveTextContent('Tue, Oct 20, 15:30 · in 13 days')
  fireEvent.click(screen.getByRole('button', { name: 'Snooze' }))
  expect(onSnooze).toHaveBeenCalledWith(new Date(2026, 9, 20, 15, 30).getTime())
})

test('says what is wrong with a time it cannot take', () => {
  const onSnooze = open()
  fireEvent.click(screen.getByRole('button', { name: 'Pick a day and time' }))
  const says = (field: string, value: string, text: string) => {
    fireEvent.change(screen.getByLabelText(field), { target: { value } })
    expect(screen.getByRole('status')).toHaveTextContent(text)
    expect(screen.getByRole('button', { name: 'Snooze' })).toBeDisabled()
  }
  says('Time', '25:00', 'Type the time like 15:00.')
  says('Day', 'someday', 'Pick a day.')
  fireEvent.change(screen.getByLabelText('Time'), { target: { value: '10:00' } })
  says('Day', 'today', 'This time has already passed.')
  fireEvent.submit(screen.getByLabelText('Time').closest('form')!)
  expect(onSnooze).not.toHaveBeenCalled()
})

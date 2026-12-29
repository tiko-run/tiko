import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DayFields } from './DayFields'

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-29T12:00:00') }))
afterEach(() => void vi.useRealTimers())

function Fields({ floating = false }) {
  const [value, setValue] = useState({ start: '2026-12-29', end: '2026-12-30' })
  return <DayFields value={value} onChange={setValue} floating={floating} />
}
const day = (name: string) => screen.getByRole('button', { name: new RegExp(name) })
const shown = () => [
  screen.getByLabelText<HTMLInputElement>('start').value,
  screen.getByLabelText<HTMLInputElement>('end').value,
]

test('one calendar sets the start and then the end', () => {
  render(<Fields />)
  fireEvent.click(day('January 5, 2027'))
  // The end was before the new start: the range moved and kept its length.
  expect(shown()).toEqual(['Jan 5, 2027', 'Jan 6, 2027'])
  fireEvent.click(day('January 8, 2027'))
  expect(shown()).toEqual(['Jan 5, 2027', 'Jan 8, 2027'])
})

test('the focused field is the one a click sets, and words are read as a date', () => {
  render(<Fields />)
  const end = screen.getByLabelText('end')
  fireEvent.focus(end)
  fireEvent.click(day('January 2, 2027'))
  expect(shown()).toEqual(['Dec 29, 2026', 'Jan 2, 2027'])
  fireEvent.focus(end)
  fireEvent.change(end, { target: { value: 'someday' } })
  fireEvent.blur(end)
  expect(end).toBeInvalid()
  // A day picked instead takes the place of the words.
  fireEvent.click(day('January 4, 2027'))
  expect(shown()).toEqual(['Dec 29, 2026', 'Jan 4, 2027'])
  fireEvent.change(end, { target: { value: 'jan 9' } })
  fireEvent.blur(end)
  expect(shown()).toEqual(['Dec 29, 2026', 'Jan 9, 2027'])
})

test('arrows walk the days, over the end of a month too', () => {
  render(<Fields />)
  fireEvent.keyDown(day('December 29, 2026'), { key: 'ArrowDown' })
  expect(day('January 5, 2027')).toHaveFocus()
  expect(screen.getByText('January 2027')).toBeInTheDocument()
  fireEvent.keyDown(day('January 5, 2027'), { key: 'PageUp' })
  expect(day('December 5, 2026')).toHaveFocus()
})

test('a floating calendar opens from a field', () => {
  render(<Fields floating />)
  expect(screen.queryByRole('grid')).toBeNull()
  fireEvent.click(screen.getByLabelText('start'))
  expect(screen.getByRole('grid', { name: 'Pick the start' })).toBeInTheDocument()
})

import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { NumberField } from './number-field'

test('a number is taken within its limits, typed or stepped', () => {
  const onChange = vi.fn()
  render(<NumberField aria-label="Votes" name="votes" min={2} max={20} value={20} onChange={onChange} />)
  const field = screen.getByRole('spinbutton', { name: 'Votes' })
  fireEvent.change(field, { target: { value: '1' } })
  fireEvent.change(field, { target: { value: '99' } })
  fireEvent.change(field, { target: { value: '1.2' } })
  expect(onChange).not.toHaveBeenCalled()
  fireEvent.change(field, { target: { value: '12' } })
  expect(onChange).toHaveBeenLastCalledWith(12)
  fireEvent.click(screen.getByRole('button', { name: 'Less votes' }))
  expect(onChange).toHaveBeenLastCalledWith(19)
  expect(screen.getByRole('button', { name: 'More votes' })).toBeDisabled()
  fireEvent.keyDown(field, { key: 'ArrowDown' })
  expect(onChange).toHaveBeenLastCalledWith(19)
  fireEvent.blur(field)
  expect(field).toHaveValue('20')
})

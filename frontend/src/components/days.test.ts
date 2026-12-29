import { expect, test } from 'vitest'
import { parseDay } from '@/modules/gantt/timeline'
import { readDate, showDate } from './days'

const now = parseDay('2026-12-29')

test.each([
  ['2027-01-05', '2027-01-05'],
  ['5.1.2027', '2027-01-05'],
  ['5.1', '2027-01-05'],
  ['20.12.', '2026-12-20'],
  ['Jan 5', '2027-01-05'],
  ['5 january', '2027-01-05'],
  ['Sept 3, 2025', '2025-09-03'],
  [' Tomorrow ', '2026-12-30'],
])('%s is read as a date', (text, iso) => {
  expect(readDate(text, now)).toBe(iso)
})

test.each(['', 'soon', '30.2.2027', '2027-13-01', '1/5', 'Jab 5', '2027-01'])(
  '"%s" is not a date',
  (text) => {
    expect(readDate(text, now)).toBeUndefined()
  },
)

test('what a field shows can be typed back', () => {
  expect(showDate('2027-01-05')).toBe('Jan 5, 2027')
  expect(readDate(showDate('2027-01-05'), now)).toBe('2027-01-05')
})

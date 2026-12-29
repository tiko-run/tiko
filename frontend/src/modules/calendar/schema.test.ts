import { expect, test } from 'vitest'
import cases from '@/modules/calendar/calendar.fixtures.json'
import { MAX_BYTES, refusal } from '@/modules/calendar/limits'
import { calendarSchema, type CalendarContent } from '@/modules/calendar/schema'

type Case = { name: string; content: object; off?: number; tasks?: number; plan?: number }

const many = <T>(count: number, make: (i: number) => T) =>
  Array.from({ length: count }, (_, i) => make(i))
const day = { start: '2026-12-28', end: '2026-12-28' }

/** `off`, `tasks` and `plan` say how many entries to fill in; backend/tests/test_modules.py does the same. */
const fill = ({ content, off, tasks, plan }: Case) => ({
  ...content,
  ...(off && { off: many(off, (i) => `jira:P${i}`) }),
  ...(tasks && { tasks: many(tasks, (i) => ({ key: `DEV-${i + 1}`, source: 'jira' })) }),
  ...(plan && { plan: Object.fromEntries(many(plan, (i) => [`jira:DEV-${i + 1}`, day])) }),
})

test.each(cases.valid as Case[])('reads: $name', (example) => {
  expect(calendarSchema.safeParse(fill(example)).success).toBe(true)
})

test.each(cases.invalid as Case[])('refuses: $name', (example) => {
  expect(calendarSchema.safeParse(fill(example)).success).toBe(false)
})

test('a change the server would refuse is named before it is made', () => {
  const empty = calendarSchema.parse({})
  const long = (count: number): CalendarContent => ({
    ...empty,
    tasks: many(count, (i) => ({ key: `${i}`.padStart(255, 'u'), source: 'caldav' })),
    plan: Object.fromEntries(many(count, (i) => [`caldav:${`${i}`.padStart(255, 'u')}`, day])),
  })
  expect(refusal(empty, long(400))).toBeUndefined()
  expect(refusal(empty, long(500))).toContain(`${MAX_BYTES / 1024} KB`)
  // One that is too big already can still be made smaller.
  expect(refusal(long(500), long(499))).toBeUndefined()
  expect(refusal(empty, { ...empty, off: many(201, (i) => `jira:P${i}`) })).toContain(
    '200 projects',
  )
  expect(refusal(empty, null)).toContain('500 tasks')
})

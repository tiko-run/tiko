import { expect, test } from 'vitest'
import cases from '@/modules/gantt/push.fixtures.json'
import { pushDependents, pushInGesture } from '@/modules/gantt/push'
import type { GanttContent } from '@/modules/gantt/schema'

// The API pushes the same way after every step (backend/app/domain/gantt_steps.py); the backend
// reads these cases too, so the two stay in step.
test.each(cases)('$name', ({ before, after, expected, pushed }) => {
  const result = pushDependents(before as GanttContent, after as GanttContent)
  expect(result.content).toEqual(expected)
  expect(result.pushed).toEqual(pushed)
})

test('a plan without links comes back as it is', () => {
  const [{ before, after }] = cases
  const plain = { ...(after as GanttContent), links: [] }
  expect(pushDependents(before as GanttContent, plain).content).toBe(plain)
})

test('dragging back within one drag takes the push back', () => {
  const { before, after, expected } = cases[0]
  const gesture = { base: before as GanttContent, moved: new Set<string>() }
  const out = pushInGesture(gesture, after as GanttContent)
  expect(out.content).toEqual(expected)
  // The bar goes back to where it was, with the pushed row still on its pushed dates.
  const back = {
    ...out.content,
    rows: out.content.rows.map((r, i) => (i === 0 ? before.rows[0] : r)),
  }
  expect(pushInGesture(gesture, back).content).toEqual(before)
})

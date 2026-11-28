import { expect, test } from 'vitest'
import cases from '@/modules/gantt/bring.fixtures.json'
import { land } from '@/modules/gantt/bring'
import type { GanttContent } from '@/modules/gantt/schema'
import { MAX_ROWS } from '@/modules/gantt/rows'

type Row = GanttContent['rows'][number]

// The API lands the same way (spec 059, slice 4) and will read these cases too.
const maker = (ids: string[]) => {
  const left = [...ids]
  return ({ key, source }: { key: string; source: string }): Row => ({
    id: left.shift()!,
    title: '',
    key,
    source,
    follow: true,
    start: '2026-12-01',
    end: '2026-12-07',
  })
}

test.each(cases)('$name', ({ before, items, fresh, ids, after, added, moved, already, deep }) => {
  const out = land(before as GanttContent, items, new Set(fresh), maker(ids))
  expect(out.content).toEqual(after)
  expect([out.added, out.moved, out.already, out.deep]).toEqual([added, moved, already, deep])
})

test('nothing lands past the row limit', () => {
  const rows = Array.from({ length: MAX_ROWS }, (_, i) => ({
    id: `r${i}`,
    title: '',
    key: `P-${i}`,
    source: 'jira',
    start: '2026-12-01',
    end: '2026-12-07',
  }))
  const content = { ...(cases[0].before as GanttContent), rows }
  const out = land(content, [{ key: 'Q-1', source: 'jira', of: 'P-0' }], new Set(), maker(['n']))
  expect([out.full, out.added]).toEqual([1, []])
})

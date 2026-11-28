import { expect, test } from 'vitest'
import cases from '@/modules/gantt/bring.fixtures.json'
import { MAX_RULES, land, withRules, type Brought } from '@/modules/gantt/bring'
import type { GanttContent } from '@/modules/gantt/schema'
import { MAX_ROWS } from '@/modules/gantt/rows'

type Row = GanttContent['rows'][number]

// The API lands the same way (spec 059, slice 4) and will read these cases too.
const maker = (ids: string[]) => {
  const left = [...ids]
  let links = 0
  return {
    row: ({ key, source }: { key: string; source: string }): Row => ({
      id: left.shift()!,
      title: '',
      key,
      source,
      follow: true,
      start: '2026-12-01',
      end: '2026-12-07',
    }),
    linkId: () => `l${++links}`,
  }
}

test.each(cases)(
  '$name',
  ({ before, items, fresh, ids, after, added, moved, lines, already, deep }) => {
    const out = land(before as GanttContent, items as Brought[], new Set(fresh), maker(ids))
    expect(out.content).toEqual(after)
    expect([out.added, out.moved, out.lines, out.already, out.deep]).toEqual([
      added,
      moved,
      lines,
      already,
      deep,
    ])
  },
)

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

test('rules are saved, replaced and dropped; past twenty a new one is not kept', () => {
  const plan = cases[0].before as GanttContent
  const rule = { groups: [{ id: 'children', label: 'Child issues', on: true }] }
  const saved = withRules(plan, { 'jira:epic': rule })
  expect(saved.bring).toEqual({ 'jira:epic': rule })
  expect(withRules(saved, { 'jira:epic': null })).not.toHaveProperty('bring')
  const full = withRules(
    plan,
    Object.fromEntries(Array.from({ length: MAX_RULES }, (_, i) => [`jira:t${i}`, rule])),
  )
  expect(Object.keys(withRules(full, { 'jira:one-more': rule }).bring!)).toHaveLength(MAX_RULES)
  // A removal in the same batch makes room, whichever comes first.
  const swapped = withRules(full, { 'jira:new': rule, 'jira:t0': null }).bring!
  expect([Object.keys(swapped).length, 'jira:new' in swapped]).toEqual([MAX_RULES, true])
})

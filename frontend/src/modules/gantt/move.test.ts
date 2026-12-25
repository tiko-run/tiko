import { describe, expect, test } from 'vitest'
import cases from '@/modules/gantt/move.fixtures.json'
import { duplicateBranch, moveAcross, sameWork, type Place } from '@/modules/gantt/move'
import type { GanttContent } from '@/modules/gantt/schema'

const ids = () => {
  let n = 0
  return () => `new-${++n}`
}

describe('moves as backend/app/domain/gantt_move.py does', () => {
  test.each(cases)('$name', (one) => {
    const [from, to] = [one.from, one.to] as unknown as GanttContent[]
    const before = JSON.stringify([from, to])
    const out = moveAcross(from, to, one.rows, one.place as Place, ids())
    if (one.refused) expect(out).toMatchObject({ refused: one.refused })
    else {
      // The server leaves out `collapsed: false`, its default.
      const plain = (value: unknown) =>
        JSON.parse(JSON.stringify(value, (key, v) => (key === 'collapsed' && !v ? undefined : v)))
      expect(plain(out)).toEqual(one.expect)
    }
    expect(JSON.stringify([from, to])).toBe(before)
  })
})

const plan = (rows: object[], links: object[] = []) =>
  ({
    start: '2026-12-01',
    end: '2026-12-31',
    scale: 'week',
    labelWidth: 160,
    rows: rows.map((r) => ({ title: '', start: '2026-12-01', end: '2026-12-02', ...r })),
    links,
    milestones: [],
  }) as unknown as GanttContent

test('a copy of a branch goes right after it, with its own ids and lines', () => {
  const content = plan(
    [{ id: 'a' }, { id: 'a1', parent: 'a' }, { id: 'a2', parent: 'a' }, { id: 'b' }],
    [
      { id: 'l', from: 'a1', to: 'a2' },
      { id: 'm', from: 'a2', to: 'b' },
    ],
  )
  const out = duplicateBranch(content, 'a', ids())!
  expect(out.rows.map((r) => [r.id, r.parent])).toEqual([
    ['a', undefined],
    ['a1', 'a'],
    ['a2', 'a'],
    ['new-1', undefined],
    ['new-2', 'new-1'],
    ['new-3', 'new-1'],
    ['b', undefined],
  ])
  expect(out.links.slice(2)).toEqual([{ id: 'new-4', from: 'new-2', to: 'new-3' }])
})

test('a branch with a tracker task is not copied: a task is planned once', () => {
  const content = plan([{ id: 'a' }, { id: 'a1', parent: 'a', key: 'DEMO-1' }])
  expect(duplicateBranch(content, 'a', ids())).toBeNull()
})

test('line order and tracker dates are nobody’s edit; a title is', () => {
  const links = [
    { id: 'z', from: 'a', to: 'b' },
    { id: 'c', from: 'b', to: 'a' },
  ]
  const before = plan([{ id: 'a', key: 'DEMO-1', follow: true }, { id: 'b' }], links)
  const synced = {
    ...before,
    links: before.links.toReversed(),
    rows: before.rows.map((r) => (r.follow ? { ...r, start: '2026-12-09', end: '2026-12-10' } : r)),
  }
  expect(sameWork(before, synced)).toBe(true)
  const edited = { ...before, rows: before.rows.map((r) => ({ ...r, title: 'New' })) }
  expect(sameWork(before, edited)).toBe(false)
})

test('a row called like a built-in of an object keeps its id', () => {
  const row = { id: 'constructor', title: 'A', start: '2026-12-01', end: '2026-12-02' }
  const out = moveAcross(plan([row]), plan([]), ['constructor'], null, ids())
  expect(out).toMatchObject({ ids: ['constructor'], to: { rows: [{ id: 'constructor' }] } })
})

test('new dates of a parent are an edit, though it is marked to follow the tracker', () => {
  const days = { start: '2026-12-01', end: '2026-12-02' }
  const before = plan([
    { id: 'p', title: 'P', key: 'DEMO-1', follow: true, ...days },
    { id: 'c', title: 'C', parent: 'p', ...days },
  ])
  const edited = {
    ...before,
    rows: before.rows.map((r) => (r.id === 'p' ? { ...r, end: '2026-12-09' } : r)),
  }
  expect(sameWork(before, edited)).toBe(false)
})

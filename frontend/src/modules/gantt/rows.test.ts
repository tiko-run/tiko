import { describe, expect, it } from 'vitest'
import {
  acceptCard,
  addRows,
  axisOf,
  bodyHeight,
  fitToPlan,
  HEADER,
  MAX_ROWS,
  roomyLabel,
  ROW_HEIGHT,
  rowHeight,
  rowsTop,
  type Row,
} from '@/modules/gantt/rows'
import type { Task } from '@/api/tasks'
import type { GanttContent } from '@/modules/gantt/schema'
import type { PlanningState } from '@/planning/context'

const OFF: PlanningState = {
  enabled: false,
  types: [],
  people: [],
  fields: [],
  views: [],
  daysOff: [],
}

const row = (id: string, key?: string): Row => ({
  id,
  ...(key && { key }),
  title: '',
  start: '2026-10-05',
  end: '2026-10-09',
})

const base: GanttContent = {
  start: '2026-10-01',
  end: '2026-10-31',
  scale: 'week',
  labelWidth: 160,
  rows: [row('a', 'DEMO-1'), row('b')],
  milestones: [],
  links: [{ id: 'l', from: 'a', to: 'b' }],
}
// 31 days over 310px of timeline: 10px a day.
const WIDTH = base.labelWidth + 310

describe('rows', () => {
  it('skips tasks already on the chart and stops at the limit', () => {
    expect(addRows(base, [row('c', 'DEMO-1'), row('d', 'DEMO-2')]).rows.map((r) => r.id)).toEqual([
      'a',
      'b',
      'd',
    ])
    const full = { ...base, rows: Array.from({ length: MAX_ROWS }, (_, i) => row(String(i))) }
    expect(addRows(full, [row('x')]).rows).toHaveLength(MAX_ROWS)
  })

  it('grows with rows and keeps one empty row', () => {
    expect(bodyHeight({ ...base, rows: [] }, OFF)).toBe(
      bodyHeight({ ...base, rows: [row('a')] }, OFF),
    )
    expect(bodyHeight(base, OFF) - bodyHeight({ ...base, rows: [row('a')] }, OFF)).toBe(ROW_HEIGHT)
  })
})

describe('expanded axis', () => {
  it('keeps the width of a day readable and lets the timeline run past the screen', () => {
    // Weeks: 31 days need at least 14px each, 434px of timeline.
    const axis = axisOf(base, WIDTH, OFF, true)
    expect(axis.px).toBe(14)
    expect(axis.width).toBe(434)
  })

  it('opens the titles wide on a wide screen, unless someone has set their width', () => {
    expect(roomyLabel(base, 1376).labelWidth).toBe(320)
    expect(roomyLabel(base, 700)).toBe(base)
    const own = { ...base, labelWidth: 200 }
    expect(roomyLabel(own, 1376)).toBe(own)
  })

  it('fills the screen when the range fits on it', () => {
    expect(axisOf(base, base.labelWidth + 620, OFF, true).px).toBe(20)
    expect(axisOf(base, WIDTH, OFF).px).toBe(10)
  })
})

describe('card drop', () => {
  it('becomes a row at the drop day, between the rows it fell on', () => {
    const at = { x: base.labelWidth + 95, y: HEADER + ROW_HEIGHT }
    const next = acceptCard(base, { key: 'DEMO-7' }, at, WIDTH, OFF)!
    expect(next.rows.map((r) => r.key ?? r.id)).toEqual(['DEMO-1', 'DEMO-7', 'b'])
    expect(next.rows[1]).toMatchObject({ start: '2026-10-10', end: '2026-10-16' })
  })

  it('lands among the rows a plan status filter shows, reading the board tasks', () => {
    const ON = { ...OFF, enabled: true }
    const plan: GanttContent = {
      ...base,
      filters: { status: ['done'] },
      rows: [
        { id: 'x', title: 'x', start: '2026-10-05', end: '2026-10-09' },
        { id: 't', key: 'DEMO-5', title: '', start: '2026-10-05', end: '2026-10-09' },
        { id: 'y', title: 'y', start: '2026-10-05', end: '2026-10-09', done: true },
      ],
    }
    const tasks = { 'DEMO-5': { state: 'ok', status_category: 'done' } as Task }
    // Between the two rows on screen, the tracker-done task and y.
    const at = { x: 300, y: rowsTop(plan, ON) + rowHeight(plan, true) }
    const next = acceptCard(plan, { key: 'DEMO-7' }, at, WIDTH, ON, tasks)!
    expect(next.rows.map((r) => r.key ?? r.id)).toEqual(['x', 'DEMO-5', 'DEMO-7', 'y'])
  })

  it('judges a following row on its tracker dates, as the Gantt draws it', () => {
    const ON = { ...OFF, enabled: true }
    const plan: GanttContent = {
      ...base,
      filters: { status: ['overdue'] },
      rows: [
        { id: 'x', title: 'x', start: '2099-01-05', end: '2099-01-09' },
        // Stored as ahead; the tracker moved its due date into the past.
        { id: 'f', key: 'DEMO-5', title: '', follow: true, start: '2099-01-05', end: '2099-01-09' },
        { id: 'y', title: 'y', start: '2026-10-05', end: '2026-10-09' },
      ],
    }
    const tasks = {
      'DEMO-5': {
        state: 'ok',
        status_category: 'new',
        start: '2026-10-01',
        due: '2026-10-02',
      } as Task,
    }
    const at = { x: 300, y: rowsTop(plan, ON) + rowHeight(plan, true) }
    const next = acceptCard(plan, { key: 'DEMO-7' }, at, WIDTH, ON, tasks)!
    expect(next.rows.map((r) => r.key ?? r.id)).toEqual(['x', 'DEMO-5', 'DEMO-7', 'y'])
    expect(next.rows[1]).toMatchObject({ start: '2099-01-05', end: '2099-01-09' })
  })

  it('is refused for a task already on the chart', () => {
    expect(acceptCard(base, { key: 'DEMO-1' }, { x: 300, y: 60 }, WIDTH, OFF)).toBeNull()
  })

  it('is refused for a task an older row plans without naming its tracker', () => {
    const card = { key: 'DEMO-1', source: 'jira' }
    expect(acceptCard(base, card, { x: 300, y: 60 }, WIDTH, OFF)).toBeNull()
    expect(addRows(base, [{ ...row('c', 'DEMO-1'), source: 'jira' }]).rows).toHaveLength(2)
  })

  it('takes the same key from another tracker next to a row that names its own', () => {
    const named = { ...base, rows: [{ ...row('a', 'DEMO-1'), source: 'jira' }] }
    const next = acceptCard(named, { key: 'DEMO-1', source: 'demo' }, { x: 300, y: 60 }, WIDTH, OFF)
    expect(next?.rows.map((r) => r.source).sort()).toEqual(['demo', 'jira'])
  })
})

describe('fit to the plan', () => {
  it('takes in every bar, stage and milestone with a little room, at a scale that suits', () => {
    const plan: GanttContent = {
      ...base,
      rows: [
        { ...row('a'), start: '2026-10-05', end: '2026-10-09' },
        {
          ...row('b'),
          start: '2026-11-02',
          end: '2026-11-06',
          stages: [{ id: 's', type: 't', start: '2026-11-02', end: '2026-12-31', people: [] }],
        },
      ],
      milestones: [{ id: 'm', date: '2026-09-28', title: 'Kickoff' }],
    }
    const fitted = fitToPlan(plan)!
    // 2026-09-28 to 2026-12-31 is 94 days apart: 5 days of room on each side, weeks.
    expect([fitted.start, fitted.end, fitted.scale]).toEqual(['2026-09-23', '2027-01-05', 'week'])
    expect(fitToPlan({ ...base, rows: [row('a')] })!.scale).toBe('day')
  })

  it('has nothing to fit in an empty plan', () => {
    expect(fitToPlan({ ...base, rows: [], milestones: [] })).toBeNull()
  })
})

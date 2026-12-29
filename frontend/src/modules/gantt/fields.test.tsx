import { describe, expect, it, vi } from 'vitest'
import {
  ADD_COLUMN_WIDTH,
  cellValue,
  COLLAPSED_WIDTH,
  COLUMN_WIDTH,
  boardColumns,
  columnsWidth,
  columnWidth,
  MIN_TIMELINE,
  MORE_COLUMNS_WIDTH,
  fits,
  MAX_COLUMNS,
  setColumnWidth,
  setValue,
  splitOptions,
  toggleCollapsed,
  toggleColumn,
  trackerLabel,
  trackerValues,
} from '@/modules/gantt/fields'
import type { Task } from '@/api/tasks'
import { fitLabel, LABEL_WIDTH, panelSticks, timelineLeft, type Row } from '@/modules/gantt/rows'
import type { GanttContent } from '@/modules/gantt/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactFlowProvider } from '@xyflow/react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GanttColumns } from '@/modules/gantt/GanttColumns'
import { RowView } from '@/modules/gantt/useRowWindow'

const row = (id: string, extra: Partial<Row> = {}): Row => ({
  id,
  title: id,
  start: '2026-10-05',
  end: '2026-10-09',
  ...extra,
})

const rows = [
  row('epic', { values: { f7: 'Q4', priority: '1' } }),
  row('child', { parent: 'epic' }),
  row('grandchild', { parent: 'child' }),
  row('own', { parent: 'epic', values: { f7: 'Q1' } }),
  row('alone'),
]
const at = (id: string) => rows.find((r) => r.id === id)!

const content: GanttContent = {
  start: '2026-10-01',
  end: '2026-12-31',
  scale: 'week',
  labelWidth: 160,
  rows,
  milestones: [],
  links: [],
}

describe('cell values', () => {
  it('come from the nearest ancestor when the row has none', () => {
    expect(cellValue(rows, at('epic'), 'f7')).toEqual({ value: 'Q4', own: true })
    expect(cellValue(rows, at('child'), 'f7')).toEqual({ value: 'Q4', own: false })
    expect(cellValue(rows, at('grandchild'), 'priority')).toEqual({ value: '1', own: false })
  })

  it('are overridden by the row and its children', () => {
    expect(cellValue(rows, at('own'), 'f7')).toEqual({ value: 'Q1', own: true })
    const under = row('under', { parent: 'own' })
    expect(cellValue([...rows, under], under, 'f7')).toEqual({ value: 'Q1', own: false })
  })

  it('are empty without any ancestor value', () => {
    expect(cellValue(rows, at('alone'), 'f7')).toEqual({ value: '', own: false })
  })
})

describe('setting a value', () => {
  it('trims and stores it', () => {
    expect(setValue(at('alone'), 'f7', '  Q2 ').values).toEqual({ f7: 'Q2' })
  })

  it('clears it to inherit again, dropping an empty map', () => {
    const cleared = setValue(at('own'), 'f7', '   ')
    expect(cleared).not.toHaveProperty('values')
    expect(cellValue([...rows.filter((r) => r.id !== 'own'), cleared], cleared, 'f7').value).toBe(
      'Q4',
    )
  })

  it('keeps the other fields of the row', () => {
    expect(setValue(at('epic'), 'f7', '').values).toEqual({ priority: '1' })
  })

  it('cuts a long value to 100 characters', () => {
    expect(setValue(at('alone'), 'f7', 'x'.repeat(150)).values!.f7).toHaveLength(100)
  })
})

describe('columns', () => {
  it('toggle on at the end and off again, keeping the values', () => {
    const shown = toggleColumn(toggleColumn(content, 'priority'), 'f7')
    expect(shown.columns).toEqual(['priority', 'f7'])
    const hidden = toggleColumn(toggleColumn(shown, 'priority'), 'f7')
    expect(hidden).not.toHaveProperty('columns')
    expect(hidden.rows).toBe(rows)
  })

  it(`stop at ${MAX_COLUMNS}`, () => {
    const full = { ...content, columns: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'] }
    expect(toggleColumn(full, 'k').columns).toEqual(full.columns)
  })

  it('take room only with Planning on', () => {
    const two = { ...content, columns: ['priority', 'f7'] }
    expect(columnsWidth(two, false)).toBe(0)
    expect(columnsWidth(two, true)).toBe(2 * COLUMN_WIDTH + ADD_COLUMN_WIDTH + 1)
  })

  it('on the board show those that fit and leave the timeline its minimum', () => {
    const six = { ...content, columns: ['a', 'b', 'c', 'd', 'e', 'f'] }
    const fixed = 160 + ADD_COLUMN_WIDTH + 1
    expect(boardColumns(six)).toEqual({ shown: six.columns, hidden: 0 })
    expect(boardColumns(six, fixed + 6 * COLUMN_WIDTH + MIN_TIMELINE)).toEqual({
      shown: six.columns,
      hidden: 0,
    })
    const narrow = fixed + MORE_COLUMNS_WIDTH + 2 * COLUMN_WIDTH + MIN_TIMELINE
    expect(boardColumns(six, narrow)).toEqual({ shown: ['a', 'b'], hidden: 4 })
    expect(columnsWidth(six, true, narrow)).toBe(
      2 * COLUMN_WIDTH + MORE_COLUMNS_WIDTH + ADD_COLUMN_WIDTH + 1,
    )
    expect(boardColumns(six, 480)).toEqual({ shown: [], hidden: 6 })
  })

  it('on the board leave the timeline its minimum even with a wide title column', () => {
    const wide = { ...content, labelWidth: 400, columns: ['a'] }
    const controls = MORE_COLUMNS_WIDTH + ADD_COLUMN_WIDTH + 1
    expect(fitLabel(wide, true, 480).labelWidth).toBe(480 - MIN_TIMELINE - controls)
    expect(480 - timelineLeft(wide, true, 480)).toBe(MIN_TIMELINE)
    expect(fitLabel(wide, true, 2000)).toBe(wide)
    expect(fitLabel(wide, true)).toBe(wide)
    expect(fitLabel(wide, true, 200).labelWidth).toBe(LABEL_WIDTH.min)
  })

  it('expanded, stay put only while the timeline keeps its minimum', () => {
    const six = { ...content, columns: ['a', 'b', 'c', 'd', 'e', 'f'] }
    const left = 160 + 6 * COLUMN_WIDTH + ADD_COLUMN_WIDTH + 1
    expect(panelSticks(six, true, left + MIN_TIMELINE)).toBe(true)
    expect(panelSticks(six, true, left + MIN_TIMELINE - 1)).toBe(false)
  })

  it('keep their own widths, store none for the default and drop one when hidden', () => {
    const shown = { ...content, columns: ['priority', 'f7'] }
    const wide = setColumnWidth(shown, 'f7', 200)
    expect(wide.columnWidths).toEqual({ f7: 200 })
    expect(columnWidth(wide, 'f7')).toBe(200)
    expect(columnWidth(wide, 'priority')).toBe(COLUMN_WIDTH)
    expect(columnsWidth(wide, true)).toBe(COLUMN_WIDTH + 200 + ADD_COLUMN_WIDTH + 1)
    expect(setColumnWidth(wide, 'f7', COLUMN_WIDTH)).not.toHaveProperty('columnWidths')
    const hidden = toggleColumn(wide, 'f7')
    expect(hidden).not.toHaveProperty('columnWidths')
    expect(hidden.columns).toEqual(['priority'])
  })

  it('collapse to a strip and open at the old width; hiding forgets the fold', () => {
    const shown = setColumnWidth({ ...content, columns: ['priority', 'f7'] }, 'f7', 200)
    const folded = toggleCollapsed(shown, 'f7')
    expect(folded.collapsed).toEqual(['f7'])
    expect(columnWidth(folded, 'f7')).toBe(COLLAPSED_WIDTH)
    expect(columnsWidth(folded, true)).toBe(COLUMN_WIDTH + COLLAPSED_WIDTH + ADD_COLUMN_WIDTH + 1)
    expect(columnWidth(toggleCollapsed(folded, 'f7'), 'f7')).toBe(200)
    expect(toggleCollapsed(folded, 'f7')).not.toHaveProperty('collapsed')
    expect(toggleColumn(folded, 'f7')).not.toHaveProperty('collapsed')
  })

  it('collapse by clicking the header, no grip while folded', () => {
    const changes: GanttContent[] = []
    const qtr = { id: 'qtr', name: 'Quarter', archived: false, type: 'text', options: [] }
    const draw = (shown: GanttContent) => (
      <QueryClientProvider client={new QueryClient()}>
        <ReactFlowProvider>
          <GanttColumns
            content={shown}
            shown={shown.columns ?? []}
            hidden={0}
            rows={[]}
            view={new RowView()}
            pinned={[]}
            fields={[{ ...qtr, kind: 'own' as const }]}
            rowHeight={34}
            lane={0}
            onChange={(next) => changes.push(next)}
            drag={() => {}}
            onRow={() => {}}
          />
        </ReactFlowProvider>
      </QueryClientProvider>
    )
    const open = { ...content, columns: ['qtr'] }
    const { rerender } = render(draw(open))
    fireEvent.click(screen.getByRole('button', { name: 'Quarter · Collapse' }))
    expect(changes.at(-1)?.collapsed).toEqual(['qtr'])
    rerender(draw(changes.at(-1)!))
    expect(screen.queryByRole('separator')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Quarter · Expand' }))
    fireEvent.click(screen.getByRole('button', { name: 'Quarter · Expand' }))
    expect(changes.at(-1)).not.toHaveProperty('collapsed')
  })

  it('resize by dragging the header edge and reset on a double click', () => {
    const changes: GanttContent[] = []
    const qtr = { id: 'qtr', name: 'Quarter', archived: false, type: 'text', options: [] }
    const shown = { ...content, columns: ['qtr'], columnWidths: { qtr: 120 } }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReactFlowProvider>
          <GanttColumns
            content={shown}
            shown={shown.columns ?? []}
            hidden={0}
            rows={[]}
            view={new RowView()}
            pinned={[]}
            fields={[{ ...qtr, kind: 'own' as const }]}
            rowHeight={34}
            lane={0}
            onChange={(next) => changes.push(next)}
            drag={(edit) => changes.push(edit(shown))}
            onRow={() => {}}
          />
        </ReactFlowProvider>
      </QueryClientProvider>,
    )
    const grip = screen.getByRole('separator', { name: 'Resize the Quarter column' })
    grip.setPointerCapture = () => {}
    fireEvent.pointerDown(grip, { clientX: 100, pointerId: 1 })
    fireEvent.pointerMove(grip, { clientX: 140, pointerId: 1 })
    fireEvent.pointerUp(grip, { pointerId: 1 })
    expect(changes.at(-1)?.columnWidths).toEqual({ qtr: 160 })
    fireEvent.pointerDown(grip, { clientX: 100, pointerId: 2 })
    fireEvent.pointerMove(grip, { clientX: 900, pointerId: 2 })
    expect(changes.at(-1)?.columnWidths).toEqual({ qtr: 320 })
    fireEvent.doubleClick(grip)
    expect(changes.at(-1)).not.toHaveProperty('columnWidths')
    fireEvent.keyDown(grip, { key: 'ArrowRight' })
    expect(changes.at(-1)?.columnWidths).toEqual({ qtr: 128 })
    fireEvent.keyDown(grip, { key: 'ArrowRight', shiftKey: true })
    expect(changes.at(-1)?.columnWidths).toEqual({ qtr: 152 })
    fireEvent.keyDown(grip, { key: 'Enter' })
    expect(changes.at(-1)).not.toHaveProperty('columnWidths')
  })

  it('name the same field on two Gantts, each with its own values', () => {
    const other = { ...content, rows: [row('x', { values: { f7: 'Q3' } })], columns: ['f7'] }
    const mine = toggleColumn(content, 'f7')
    expect(mine.columns).toEqual(other.columns)
    expect(cellValue(other.rows, other.rows[0], 'f7').value).toBe('Q3')
    expect(cellValue(mine.rows, at('child'), 'f7').value).toBe('Q4')
  })
})

describe('typed fields', () => {
  const est = {
    id: 'est',
    name: 'Estimate',
    archived: false,
    type: 'number',
    options: [],
    kind: 'own' as const,
  }
  const qtr = {
    id: 'qtr',
    name: 'Quarter',
    archived: false,
    type: 'list',
    options: ['Q1', 'Q2'],
    kind: 'own' as const,
  }

  it('a cell takes only what fits its field', () => {
    expect(fits(est, '2.5')).toBe(true)
    expect(fits(est, 'two')).toBe(false)
    expect(fits(qtr, 'Q2')).toBe(true)
    expect(fits(qtr, 'Q9')).toBe(false)
    expect(fits(qtr, '')).toBe(true)
    expect(splitOptions(' Q1, q1 ,, Q2 ')).toEqual(['Q1', 'Q2'])
  })

  it('a list cell picks an option and keeps a removed one shown', () => {
    const saved: Row[] = []
    const plain = {
      ...content,
      columns: ['qtr', 'est'],
      rows: [row('a', { values: { qtr: 'Q0' } })],
    }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReactFlowProvider>
          <GanttColumns
            content={plain}
            shown={plain.columns ?? []}
            hidden={0}
            rows={plain.rows}
            view={new RowView()}
            pinned={[]}
            fields={[qtr, est]}
            rowHeight={34}
            lane={0}
            onChange={() => {}}
            drag={() => {}}
            onRow={(r) => saved.push(r)}
          />
        </ReactFlowProvider>
      </QueryClientProvider>,
    )
    const cell = screen.getByRole('combobox', { name: 'Quarter of a' })
    expect(cell).toHaveTextContent('Q0')
    fireEvent.keyDown(cell, { key: 'Enter' })
    fireEvent.keyDown(screen.getByRole('option', { name: 'Q2' }), { key: 'Enter' })
    expect(saved.at(-1)?.values).toEqual({ qtr: 'Q2' })
    const number = screen.getByRole('textbox', { name: 'Estimate of a' })
    fireEvent.focus(number)
    fireEvent.change(number, { target: { value: 'soon' } })
    fireEvent.blur(number)
    expect(saved).toHaveLength(1)
  })
})

describe('tracker fields', () => {
  const quarter = {
    id: 'tq',
    name: 'Quarter',
    archived: false,
    type: 'option',
    options: [],
    kind: 'tracker' as const,
    source: 'demo',
    tracker_field: 'quarter',
  }

  it('columns that do not fit are counted in a button that expands the Gantt', () => {
    const onMore = vi.fn()
    const wide = { ...content, columns: ['a', 'b', 'c'] }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReactFlowProvider>
          <GanttColumns
            content={wide}
            shown={['a']}
            hidden={2}
            onMore={onMore}
            rows={[]}
            view={new RowView()}
            pinned={[]}
            fields={[]}
            rowHeight={34}
            lane={0}
            onChange={() => {}}
            drag={() => {}}
            onRow={() => {}}
          />
        </ReactFlowProvider>
      </QueryClientProvider>,
    )
    expect(screen.getAllByTitle('Unknown · Collapse')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '2 more columns · Expand' }))
    expect(onMore).toHaveBeenCalledOnce()
  })

  it('a tracker field is found by name and becomes a column', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/planning/field-sources')
        return Response.json([{ id: 'demo', name: 'the demo tracker' }])
      if (url.startsWith('/api/planning/field-sources/demo/fields'))
        return Response.json([{ id: 'quarter', name: 'Quarter', type: 'option', project: null }])
      if (url === '/api/planning/fields/tracker') return Response.json(quarter)
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetchMock)
    const changed: GanttContent[] = []
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReactFlowProvider>
          <GanttColumns
            content={content}
            shown={content.columns ?? []}
            hidden={0}
            rows={[]}
            view={new RowView()}
            pinned={[]}
            fields={[]}
            rowHeight={34}
            lane={0}
            onChange={(next) => changed.push(next)}
            drag={() => {}}
            onRow={() => {}}
          />
        </ReactFlowProvider>
      </QueryClientProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }))
    fireEvent.click(await screen.findByRole('button', { name: 'From tracker' }))
    fireEvent.click(await screen.findByRole('button', { name: /Quarter/ }))
    await waitFor(() => expect(changed.at(-1)?.columns).toEqual(['tq']))
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/planning/fields/tracker',
      expect.objectContaining({ body: '{"source":"demo","field":"quarter"}' }),
    )
    vi.unstubAllGlobals()
  })

  it('a tracker cell shows the task value, read only and never the parent one', () => {
    const plain = {
      ...content,
      columns: ['tq'],
      rows: [
        row('g'),
        row('a', { parent: 'g', key: 'DEMO-1' }),
        row('b', { parent: 'g', key: 'DEMO-2' }),
      ],
    }
    const task = (key: string, values: string[]) =>
      ({ key, state: 'ok', fields: { quarter: values } }) as unknown as Task
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReactFlowProvider>
          <GanttColumns
            content={plain}
            shown={plain.columns ?? []}
            hidden={0}
            rows={plain.rows}
            view={new RowView()}
            pinned={[]}
            fields={[quarter]}
            taskOf={(r) =>
              r.key ? task(r.key, r.key === 'DEMO-1' ? ['Q1', 'Q2'] : []) : undefined
            }
            rowHeight={34}
            lane={0}
            onChange={() => {}}
            drag={() => {}}
            onRow={() => {}}
          />
        </ReactFlowProvider>
      </QueryClientProvider>,
    )
    expect(screen.getByText('Q1, Q2')).toBeInTheDocument()
    expect(screen.getByTitle('Q1, Q2. From the demo tracker: Quarter')).toBeInTheDocument()
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
    expect(screen.getAllByTitle('From the demo tracker: Quarter')).toHaveLength(2)
  })
})

describe('review rules', () => {
  it('options fold case like the server and a tracker value keeps to its site', () => {
    expect(splitOptions('Straße, STRASSE, Q1')).toEqual(['Straße', 'Q1'])
    const field = {
      id: 'f',
      name: 'Quarter',
      archived: false,
      type: 'option',
      options: [],
      kind: 'tracker' as const,
      site: 'jira.example.com',
      tracker_field: 'quarter',
    }
    const task = (url: string) =>
      ({ state: 'ok', url, fields: { quarter: ['Q1'] } }) as unknown as Task
    expect(trackerValues(field, task('https://jira.example.com/browse/A-1'))).toEqual(['Q1'])
    expect(trackerValues(field, task('https://old.example.com/browse/A-1'))).toEqual([])
  })
})

it('a tracker date reads in words, other values as they are', () => {
  expect(trackerLabel({ type: 'date' }, '2026-12-08')).toMatch(/^Dec 8/)
  expect(trackerLabel({ type: 'option' }, '2026-12-08')).toBe('2026-12-08')
})

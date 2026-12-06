import { describe, expect, it, vi } from 'vitest'
import {
  ADD_COLUMN_WIDTH,
  cellValue,
  COLUMN_WIDTH,
  columnsWidth,
  columnWidth,
  fits,
  MAX_COLUMNS,
  setColumnWidth,
  setValue,
  splitOptions,
  toggleColumn,
  trackerLabel,
  trackerValues,
} from '@/modules/gantt/fields'
import type { Task } from '@/api/tasks'
import type { Row } from '@/modules/gantt/rows'
import type { GanttContent } from '@/modules/gantt/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactFlowProvider } from '@xyflow/react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GanttColumns } from '@/modules/gantt/GanttColumns'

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

  it('resize by dragging the header edge and reset on a double click', () => {
    const changes: GanttContent[] = []
    const qtr = { id: 'qtr', name: 'Quarter', archived: false, type: 'text', options: [] }
    const shown = { ...content, columns: ['qtr'], columnWidths: { qtr: 120 } }
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ReactFlowProvider>
          <GanttColumns
            content={shown}
            visible={[]}
            fields={[{ ...qtr, kind: 'own' as const }]}
            rowHeight={34}
            lane={0}
            onChange={(next) => changes.push(next)}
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
            visible={plain.rows}
            fields={[qtr, est]}
            rowHeight={34}
            lane={0}
            onChange={() => {}}
            onRow={(r) => saved.push(r)}
          />
        </ReactFlowProvider>
      </QueryClientProvider>,
    )
    const cell = screen.getByRole('combobox', { name: 'Quarter of a' }) as HTMLSelectElement
    expect(cell.value).toBe('Q0')
    fireEvent.change(cell, { target: { value: 'Q2' } })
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
            visible={[]}
            fields={[]}
            rowHeight={34}
            lane={0}
            onChange={(next) => changed.push(next)}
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
            visible={plain.rows}
            fields={[quarter]}
            taskOf={(r) =>
              r.key ? task(r.key, r.key === 'DEMO-1' ? ['Q1', 'Q2'] : []) : undefined
            }
            rowHeight={34}
            lane={0}
            onChange={() => {}}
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

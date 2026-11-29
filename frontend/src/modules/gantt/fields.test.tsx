import { describe, expect, it } from 'vitest'
import {
  ADD_COLUMN_WIDTH,
  cellValue,
  COLUMN_WIDTH,
  columnsWidth,
  fits,
  MAX_COLUMNS,
  setValue,
  splitOptions,
  toggleColumn,
} from '@/modules/gantt/fields'
import type { Row } from '@/modules/gantt/rows'
import type { GanttContent } from '@/modules/gantt/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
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

  it('name the same field on two Gantts, each with its own values', () => {
    const other = { ...content, rows: [row('x', { values: { f7: 'Q3' } })], columns: ['f7'] }
    const mine = toggleColumn(content, 'f7')
    expect(mine.columns).toEqual(other.columns)
    expect(cellValue(other.rows, other.rows[0], 'f7').value).toBe('Q3')
    expect(cellValue(mine.rows, at('child'), 'f7').value).toBe('Q4')
  })
})

describe('typed fields', () => {
  const est = { id: 'est', name: 'Estimate', archived: false, type: 'number' as const, options: [] }
  const qtr = {
    id: 'qtr',
    name: 'Quarter',
    archived: false,
    type: 'list' as const,
    options: ['Q1', 'Q2'],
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
        <GanttColumns
          content={plain}
          visible={plain.rows}
          fields={[qtr, est]}
          rowHeight={34}
          lane={0}
          onChange={() => {}}
          onRow={(r) => saved.push(r)}
        />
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

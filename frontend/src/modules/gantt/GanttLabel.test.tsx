import { render, screen } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import type { ComponentProps } from 'react'
import { expect, test, vi } from 'vitest'
import { ReadOnlyContext } from '@/canvas/readonly'
import { GanttLabel } from '@/modules/gantt/GanttLabel'
import type { Row } from '@/modules/gantt/rows'
import { BoardSourcesContext } from '@/sources/board-sources'

type Props = ComponentProps<typeof GanttLabel>

const row: Row = {
  id: 'r1',
  title: '',
  key: 'DEMO-1',
  source: 'jira',
  start: '2026-10-05',
  end: '2026-10-09',
}

function renderLabel(mixed: boolean, readOnly = false, more: Partial<Props> = {}) {
  const noop = vi.fn()
  render(
    <ReactFlowProvider>
      <ReadOnlyContext.Provider value={readOnly}>
        <BoardSourcesContext.Provider value={{ mixed, defaultSource: 'jira' }}>
          <GanttLabel
            row={row}
            depth={0}
            hasChildren={false}
            url="https://tracker.example/DEMO-1"
            height={34}
            onTitle={noop}
            onToggle={noop}
            onMenu={noop}
            onAddChild={noop}
            onPress={noop}
            {...more}
          />
        </BoardSourcesContext.Provider>
      </ReadOnlyContext.Provider>
    </ReactFlowProvider>,
  )
  return document.querySelector('.group\\/label') as HTMLElement
}

test('on a board with mixed trackers the mark takes the grip slot, not room from the title', () => {
  const label = renderLabel(true)
  const mark = screen.getByRole('img', { name: 'Jira' })
  expect(label.firstElementChild!.contains(mark)).toBe(true)
  expect(screen.getByText('DEMO-1').parentElement!.contains(mark)).toBe(false)
  // The grip comes back on hover, in the same 14px slot.
  const grip = label.querySelector('.lucide-grip-vertical')!
  expect(grip.getAttribute('class')).toContain('group-hover/label:block')
  expect(label.firstElementChild!.className).toContain('group-hover/label:hidden')
})

test('on a board with one tracker the row keeps its grip and has no mark', () => {
  const label = renderLabel(false)
  expect(screen.queryByRole('img')).toBeNull()
  expect(label.firstElementChild!.getAttribute('class')).toContain('lucide-grip-vertical')
  expect(label.firstElementChild!.getAttribute('class')).not.toContain('hidden')
})

test('a viewer opens the task from its key, an editor does not', () => {
  renderLabel(false, true)
  const key = screen.getByRole('link', { name: 'DEMO-1' })
  expect(key.getAttribute('href')).toBe('https://tracker.example/DEMO-1')
  // The module body ignores a viewer's pointer; the link must not.
  expect(key.className).toContain('pointer-events-auto')
})

test('an editor keeps the key as text', () => {
  renderLabel(false)
  expect(screen.queryByRole('link', { name: 'DEMO-1' })).toBeNull()
})

test('a row whose key means nothing is named by its title', () => {
  const key = '6Task00000000001'
  const task = { source: 'todoist', key, summary: 'Buy milk', type_name: 'Home', state: 'ok' }
  const todoist = { ...row, key, source: 'todoist' }
  renderLabel(false, false, { row: todoist, task: task as Props['task'] })
  expect(screen.getByRole('button', { name: 'More for Buy milk' })).toBeTruthy()
  expect(document.body.innerHTML).not.toContain(key)
})

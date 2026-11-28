import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Relations, Task } from '@/api/tasks'
import { Popover } from '@/components/ui/popover'
import { BringWindow } from '@/modules/gantt/BringWindow'

const task = (key: string, type_name = 'Story') =>
  ({ source: 'jira', key, type_name, url: `https://x/${key}`, fetched_at: 'now' }) as Task

const relations: Relations = {
  sources: {
    jira: [
      {
        of: 'P-1',
        groups: [
          {
            id: 'children',
            label: 'Child issues',
            kind: 'under',
            blocking: false,
            count: 2,
            tasks: [task('P-2'), task('P-3')],
          },
          {
            id: 'subtasks',
            label: 'Sub-tasks',
            kind: 'under',
            blocking: false,
            count: 1,
            tasks: [task('P-4', 'Sub-task')],
          },
        ],
      },
    ],
  },
}

test('children start ticked; Add brings them under their task', () => {
  const onBring = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Popover open>
        <BringWindow
          relations={relations}
          asked={[task('P-1', 'Epic')]}
          preview={(items) => ({ rows: items.length, already: 0, left: 0 })}
          onBring={onBring}
          onClose={() => {}}
        />
      </Popover>
    </QueryClientProvider>,
  )
  expect(screen.getByText('Bring along with P-1?')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Add 2' }))
  expect(onBring.mock.calls[0][0]).toEqual([
    { key: 'P-2', source: 'jira', of: 'P-1' },
    { key: 'P-3', source: 'jira', of: 'P-1' },
  ])
})

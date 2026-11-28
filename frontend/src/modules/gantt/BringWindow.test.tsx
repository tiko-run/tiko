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
          {
            id: 'link:10000:in',
            label: 'is blocked by',
            kind: 'link',
            blocking: true,
            count: 1,
            tasks: [task('B-1', 'Bug')],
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
          inPlan={() => false}
          preview={(items) => ({ rows: items.length, lines: 0, already: 0, left: 0 })}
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

test('a blocking link brings its task with a line, unless the line is unticked', () => {
  const onBring = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Popover open>
        <BringWindow
          relations={relations}
          asked={[task('P-1', 'Epic')]}
          inPlan={() => false}
          preview={(items) => ({ rows: items.length, lines: 0, already: 0, left: 0 })}
          onBring={onBring}
          onClose={() => {}}
        />
      </Popover>
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByText('is blocked by').closest('label')!.querySelector('button')!)
  fireEvent.click(screen.getByRole('button', { name: 'Add 3' }))
  expect(onBring.mock.calls[0][0].at(-1)).toEqual({
    key: 'B-1',
    source: 'jira',
    of: 'P-1',
    link: 'in',
    line: true,
  })
})

test('"Do the same" saves the choice as a rule of the plan, every group seen', () => {
  const onBring = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Popover open>
        <BringWindow
          relations={relations}
          asked={[task('P-1', 'Epic')]}
          inPlan={() => false}
          preview={(items) => ({ rows: items.length, lines: 0, already: 0, left: 0 })}
          onBring={onBring}
          onClose={() => {}}
        />
      </Popover>
    </QueryClientProvider>,
  )
  fireEvent.click(
    screen
      .getByText('Do the same for every Epic in this plan')
      .closest('label')!
      .querySelector('button')!,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Add 2' }))
  expect(onBring.mock.calls[0][2]).toEqual({
    'jira:epic': {
      groups: [
        { id: 'children', label: 'Child issues', on: true },
        { id: 'subtasks', label: 'Sub-tasks', on: false },
        { id: 'link:10000:in', label: 'is blocked by', on: false, line: true },
      ],
    },
  })
})

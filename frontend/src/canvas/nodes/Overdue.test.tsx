import { render } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Task } from '@/api/tasks'
import { Overdue } from '@/canvas/nodes/TaskBits'

beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 9, 21, 12) }))
afterEach(() => vi.useRealTimers())

const said = (task: Partial<Task>) =>
  render(<Overdue task={{ status_category: 'new', ...task } as Task} />).container.textContent

test('says how late an open task is, and nothing on its due day or once it is done', () => {
  expect(said({ due: '2026-10-18' })).toBe('3 days late')
  expect(said({ due: '2026-10-20' })).toBe('1 day late')
  expect(said({ due: '2026-10-21' })).toBe('')
  expect(said({ due: null })).toBe('')
  expect(said({ due: '2026-10-18', status_category: 'done' })).toBe('')
})

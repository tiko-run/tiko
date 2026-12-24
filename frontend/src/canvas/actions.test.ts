import { expect, test, vi } from 'vitest'
import { pinnedActions, selectionActions } from '@/canvas/actions'

const everything = () =>
  selectionActions({
    cards: { expanded: 2, collapsed: 1 },
    onCollapse: vi.fn(),
    hide: { hidden: true, toggle: vi.fn() },
    onDuplicate: vi.fn(),
    onCopyLink: vi.fn(),
    convert: { to: 'code', run: vi.fn() },
    stack: { on: true, toggle: vi.fn() },
    onSaveSticker: vi.fn(),
    onVote: vi.fn(),
    onAddTimer: vi.fn(),
    onOrder: vi.fn(),
    lock: { locked: false, toggle: vi.fn() },
    onDelete: vi.fn(),
  })
const pins = (kinds: Parameters<typeof pinnedActions>[1]['kinds'], count = 1, locked = false) =>
  pinnedActions(everything(), { kinds, count, locked }).map((one) => one.id)

test('no type shows more than two actions of its own, whatever it can do', () => {
  expect(pins(['sticky'])).toEqual(['duplicate'])
  expect(pins(['task_card'])).toEqual(['collapse', 'timer'])
  expect(pins(['frame'])).toEqual(['hide', 'duplicate'])
  expect(pins(['module'])).toEqual([])
  expect(pins(['sticky', 'frame'], 2)).toEqual(['vote'])
  expect(pins(['sticky'], 1, true)).toEqual(['duplicate', 'lock'])
})

test('what is not offered leaves no item and no empty group', () => {
  const groups = selectionActions({
    cards: { expanded: 0, collapsed: 0 },
    onCollapse: vi.fn(),
    onDelete: vi.fn(),
  })
  expect(groups.map((group) => group.map((one) => one.id))).toEqual([['delete']])
  expect(
    everything()
      .flat()
      .filter((one) => one.after)
      .map((one) => one.id),
  ).toEqual(['vote', 'timer', 'delete'])
})

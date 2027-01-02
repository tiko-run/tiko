import { expect, test } from 'vitest'
import { handle } from '@/lib/username'

test('a username the server made up is not shown', () => {
  expect(handle('u-0123456789ab')).toBe('')
  expect(handle('u-0123456789ab', 'ada@example.com')).toBe('ada@example.com')
  expect(handle('ada', 'ada@example.com')).toBe('ada')
  expect(handle('u-turn')).toBe('u-turn')
})

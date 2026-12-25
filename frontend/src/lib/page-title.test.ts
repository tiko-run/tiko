import { renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import { useBoardTitle, useTitleCount } from '@/lib/page-title'

test('the tab shows the board, follows a rename and goes back to tiko', () => {
  const { rerender, unmount } = renderHook(({ name }) => useBoardTitle(name), {
    initialProps: { name: 'Retro' as string | undefined },
  })
  expect(document.title).toBe('Retro – tiko')
  rerender({ name: 'Retro 2' })
  expect(document.title).toBe('Retro 2 – tiko')
  rerender({ name: undefined })
  expect(document.title).toBe('tiko')
  unmount()
})

test('a rename while reminders are due keeps the count', () => {
  const title = renderHook(({ name }) => useBoardTitle(name), { initialProps: { name: 'Retro' } })
  const due = renderHook(() => useTitleCount(2))
  title.rerender({ name: 'Planning' })
  expect(document.title).toBe('(2) Planning – tiko')
  due.unmount()
  expect(document.title).toBe('Planning – tiko')
  title.unmount()
})

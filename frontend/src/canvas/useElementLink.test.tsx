import { act, render, screen } from '@testing-library/react'
import { Toaster } from 'sonner'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { AppNode } from '@/canvas/types'
import { copyElementLink, useElementLink } from '@/canvas/useElementLink'

vi.mock('@xyflow/react', () => ({
  useStore: () => true,
  useStoreApi: () => ({ getState: () => ({ panZoom: 'pan' }) }),
}))

const node = (id: string) => ({ id }) as AppNode
const jump = vi.fn()

function Board(props: { nodes: AppNode[]; synced?: boolean; settled?: boolean }) {
  const { nodes, synced = true, settled = true } = props
  const exists = (id: string) => nodes.some((n) => n.id === id)
  const linked = useElementLink(nodes, exists, { settled, synced }, jump)
  return <p>{linked ? 'linked' : 'plain'}</p>
}

beforeEach(() => {
  vi.useFakeTimers()
  jump.mockClear()
  window.history.replaceState(null, '', '/?board=b&element=n1')
})
afterEach(() => vi.useRealTimers())
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms))

test('the board moves to the element once, and the address forgets it', () => {
  const { rerender } = render(<Board nodes={[node('n1')]} settled={false} />)
  wait(50)
  expect(jump).not.toHaveBeenCalled()
  rerender(<Board nodes={[node('n1')]} />)
  wait(50)
  expect(jump).toHaveBeenCalledExactlyOnceWith('n1', 'pan')
  expect(window.location.search).toBe('?board=b')
  rerender(<Board nodes={[node('n1'), node('n2')]} />)
  wait(5000)
  expect(jump).toHaveBeenCalledTimes(1)
  expect(screen.getByText('plain')).toBeTruthy()
})

test('an element that comes with the live board is waited for', () => {
  const { rerender } = render(<Board nodes={[]} synced={false} settled={false} />)
  wait(5000)
  expect(jump).not.toHaveBeenCalled()
  rerender(<Board nodes={[node('n1')]} />)
  wait(50)
  expect(jump).toHaveBeenCalledWith('n1', 'pan')
})

test('a link to an element that is gone says so', () => {
  render(
    <>
      <Toaster />
      <Board nodes={[node('other')]} />
    </>,
  )
  wait(2000)
  expect(jump).not.toHaveBeenCalled()
  expect(screen.getByText(/is not on the board any more/)).toBeTruthy()
  expect(window.location.search).toBe('?board=b')
})

test('without a clipboard the link is shown to copy by hand', async () => {
  vi.useRealTimers()
  render(<Toaster />)
  await copyElementLink('b', 'n1')
  expect(await screen.findByText(/\?board=b&element=n1$/)).toBeTruthy()
})

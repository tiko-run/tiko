import { render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { announce, useArrival } from '@/canvas/arrive'

const animate = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  animate.mockReset()
  HTMLElement.prototype.animate = animate as never
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete (HTMLElement.prototype as Partial<HTMLElement>).animate
})

function Card({ id }: { id: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useArrival(id, ref)
  return (
    <div className="react-flow__node">
      <div ref={ref} />
    </div>
  )
}

test('an added card comes from its button once, and never scales', () => {
  announce(['a'], { x: 100, y: 400 })
  render(<Card id="a" />).unmount()
  expect(animate).toHaveBeenCalledOnce()
  const [frames] = animate.mock.calls[0]
  expect(frames[0].translate).toBe('100px 400px')
  expect(JSON.stringify(frames)).not.toContain('scale')
  render(<Card id="a" />)
  expect(animate).toHaveBeenCalledOnce()
})

test('several come in place one after another', () => {
  announce(['a', 'b'], { x: 100, y: 400 })
  render(
    <>
      <Card id="a" />
      <Card id="b" />
    </>,
  )
  expect(animate.mock.calls.map(([, options]) => options.delay)).toEqual([0, 25])
  expect(animate.mock.calls[0][0][0].translate).toBe('0px 8px')
})

test('nothing plays for a card nobody just added, one found late, or with reduced motion', () => {
  render(<Card id="old" />)
  announce(['late'])
  vi.advanceTimersByTime(1100)
  render(<Card id="late" />)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  announce(['calm'])
  render(<Card id="calm" />)
  expect(animate).not.toHaveBeenCalled()
})

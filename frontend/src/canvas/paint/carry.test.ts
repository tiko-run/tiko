import type { NodeChange } from '@xyflow/react'
import { expect, test, vi } from 'vitest'
import { createCarry, type Shifts } from '@/canvas/paint/carry'
import type { AppNode } from '@/canvas/types'

const at = (id: string, x: number, y: number, dragging = true): NodeChange<AppNode> => ({
  id,
  type: 'position',
  position: { x, y },
  dragging,
})

function board(...ids: string[]) {
  const nodes = new Map(
    ids.map((id) => [id, { id, position: { x: 10, y: 20 }, dragging: false } as AppNode]),
  )
  const log: string[] = []
  const show = vi.fn((shifts: Shifts) => void log.push(shifts.size ? 'show' : 'give back'))
  const pass = vi.fn((changes: NodeChange<AppNode>[]) => {
    log.push('pass')
    for (const change of changes)
      if (change.type === 'position' && change.position)
        nodes.set(change.id, {
          ...nodes.get(change.id)!,
          position: change.position,
          dragging: change.dragging,
        })
  })
  const carry = createCarry({ nodeOf: (id) => nodes.get(id), show })
  return {
    nodes,
    log,
    show,
    pass,
    carry,
    step: (...c: NodeChange<AppNode>[]) => carry.change(c, pass),
  }
}

test('the first step of a drag is told, the next ones only move what is drawn', () => {
  const { step, pass, show, nodes } = board('a', 'b')
  step(at('a', 11, 20), at('b', 11, 20))
  expect(pass).toHaveBeenCalledTimes(1)
  step(at('a', 30, 25), at('b', 30, 25))
  step(at('a', 40, 26), at('b', 40, 26))
  expect(pass).toHaveBeenCalledTimes(1)
  expect(show.mock.lastCall?.[0].get('b')).toEqual({ x: 29, y: 6 })
  expect(nodes.get('a')?.position).toEqual({ x: 11, y: 20 })
})

test('letting go is told once, and the drop reads the last place at once', async () => {
  const { step, pass, nodes, log, carry } = board('a')
  step(at('a', 11, 20))
  step(at('a', 40, 26))
  step(at('a', 41, 26, false))
  expect(log).toEqual(['pass', 'show', 'give back', 'pass'])
  expect(pass.mock.lastCall?.[0]).toEqual([at('a', 41, 26, false)])
  expect(nodes.get('a')).toMatchObject({ position: { x: 41, y: 26 }, dragging: false })
  const stale = { id: 'a', position: { x: 11, y: 20 } } as AppNode
  expect(carry.placed(stale).position).toEqual({ x: 41, y: 26 })
  await Promise.resolve()
  expect(carry.placed(stale)).toBe(stale)
})

test('any other change finds the elements where they are seen', () => {
  const { step, nodes, log } = board('a', 'b')
  step(at('a', 11, 20))
  step(at('a', 40, 26))
  step({ id: 'b', type: 'select', selected: true })
  expect(log).toEqual(['pass', 'show', 'give back', 'pass', 'pass'])
  expect(nodes.get('a')?.position).toEqual({ x: 40, y: 26 })
})

test('an element that is gone, or that no longer is in hand, is left to React', () => {
  const { step, pass, show, nodes } = board('a')
  step(at('a', 11, 20))
  nodes.delete('a')
  step(at('a', 40, 26))
  expect(pass).toHaveBeenCalledTimes(2)
  expect(show).not.toHaveBeenCalled()
})

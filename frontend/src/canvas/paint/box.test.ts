import type { NodeChange } from '@xyflow/react'
import { expect, test, vi } from 'vitest'
import { createBox } from '@/canvas/paint/box'
import type { AppNode } from '@/canvas/types'

const pick = (id: string, selected = true): NodeChange<AppNode> => ({
  id,
  type: 'select',
  selected,
})

function board(html: string[] = []) {
  let drawing = true
  const marks: Record<string, { selected?: boolean }> = { a: {}, b: {}, c: {} }
  const pass = vi.fn()
  const side = {
    marksOf: (id: string) => [marks[id]],
    mark: (id: string) => !html.includes(id),
    pass,
  }
  const box = createBox(() => drawing)
  return {
    marks,
    pass,
    step: (...changes: NodeChange<AppNode>[]) => box.nodes(changes, side),
    letGo() {
      drawing = false
      box.settle()
    },
  }
}

test('while the box is drawn React hears nothing, and all of it once at the end', () => {
  const { step, pass, marks, letGo } = board()
  step(pick('a'))
  step(pick('b'))
  step(pick('a', false), pick('c'))
  expect(pass).not.toHaveBeenCalled()
  expect(marks).toEqual({ a: { selected: false }, b: { selected: true }, c: { selected: true } })
  letGo()
  expect(pass).toHaveBeenCalledTimes(1)
  expect(pass).toHaveBeenCalledWith([pick('a', false), pick('b'), pick('c')])
  letGo()
  expect(pass).toHaveBeenCalledTimes(1)
})

test('what is HTML is told at once', () => {
  const { step, pass, letGo } = board(['b'])
  step(pick('a'), pick('b'))
  expect(pass).toHaveBeenCalledExactlyOnceWith([pick('b')])
  letGo()
  expect(pass).toHaveBeenLastCalledWith([pick('a')])
})

test('picking without a box goes straight through', () => {
  const { step, pass, letGo } = board()
  letGo()
  step(pick('a'))
  expect(pass).toHaveBeenCalledExactlyOnceWith([pick('a')])
})

test('what turned into HTML half way is not picked again at the end', () => {
  const html: string[] = []
  const { step, pass, letGo } = board(html)
  step(pick('a'), pick('b'))
  html.push('a')
  step(pick('a', false))
  expect(pass).toHaveBeenLastCalledWith([pick('a', false)])
  letGo()
  expect(pass).toHaveBeenLastCalledWith([pick('b')])
})

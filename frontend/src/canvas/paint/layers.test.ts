import { expect, test } from 'vitest'
import { distance, lifted, lineBox, pieces, type Layer } from '@/canvas/paint/layers'

const box = (id: string, x: number, html = false): Layer => ({
  id,
  box: { x, y: 0, width: 100, height: 100 },
  html,
})
const line = (id: string, ...points: [number, number][]): Layer => {
  const at = points.map(([x, y]) => ({ x, y }))
  return { id, box: lineBox(at), line: at, html: false }
}

test('what lies on an HTML element is HTML, and what lies on that', () => {
  const up = lifted([box('plan', 0, true), box('on', 50), box('onThat', 140), box('away', 400)])
  expect([...up]).toEqual(['on', 'onThat'])
})

test('what is under an HTML element stays on the canvas, and so does a neighbor', () => {
  expect(lifted([box('under', 50), box('plan', 0, true), box('beside', 100)]).size).toBe(0)
})

test('an arrow counts by its line, not by the box around it', () => {
  const plan = { ...box('plan', 0, true), box: { x: 0, y: 0, width: 40, height: 40 } }
  const past = line('past', [0, 200], [200, 0])
  const across = line('across', [-10, 20], [200, 20])
  expect([...lifted([plan, past, across])]).toEqual(['across'])
})

test('distance to a line is to its nearest piece', () => {
  const at = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ]
  expect(distance(at, { x: 5, y: 3 })).toBe(3)
  expect(distance(at, { x: 14, y: 5 })).toBe(4)
})

test('a line is left out where its dashes say, across corners', () => {
  const at = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ]
  expect(pieces(at, null)).toEqual([at])
  expect(pieces(at, '8 4 100')).toEqual([
    [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
    ],
    [
      { x: 10, y: 2 },
      { x: 10, y: 10 },
    ],
  ])
})

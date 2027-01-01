import { expect, test } from 'vitest'
import { spoken } from '@/canvas/paint/spoken'

function element(html: string) {
  const box = document.createElement('div')
  box.innerHTML = html
  return box
}

test('names an element by its type and text', () => {
  expect(spoken('sticky', element('<p>Ship  on\n Friday</p>'))).toBe('Sticky note: Ship on Friday')
  expect(spoken('shape', element(''))).toBe('Shape')
})

test('a reaction does not take the place of the text', () => {
  const note = element('<p>Ship it</p><div class="reactions"><img alt="Like"></div>')
  expect(spoken('sticky', note)).toBe('Sticky note: Ship it')
})

test('cuts a long text', () => {
  expect(spoken('text', element(`<p>${'a'.repeat(200)}</p>`))).toBe(`Text: ${'a'.repeat(80)}…`)
})

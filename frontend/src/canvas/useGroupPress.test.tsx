import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, expect, test } from 'vitest'
import type { AppNode } from '@/canvas/types'
import { useGroupPress } from '@/canvas/useGroupPress'

beforeAll(() => {
  // jsdom has no PointerEvent.
  window.PointerEvent ??= class extends MouseEvent {
    isPrimary: boolean
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init)
      this.isPrimary = init.isPrimary ?? false
    }
  } as unknown as typeof PointerEvent
})

function setup(selected: string) {
  let picked = selected.split('')
  const node = (id: string, group?: string) =>
    ({ id, type: 'sticky', selected: picked.includes(id), data: { group } }) as unknown as AppNode
  function Board() {
    const press = useGroupPress(
      true,
      () => [node('a', 'g'), node('b', 'g'), node('c')],
      (ids) => (picked = ids),
    )
    return (
      <div onPointerDownCapture={press.onPointerDownCapture}>
        {['a', 'b', 'c'].map((id) => (
          <div key={id} className="react-flow__node" data-id={id}>
            <p onClick={() => press.onNodeClick(id)}>{id}</p>
            <div className="reactions">
              <button>react {id}</button>
            </div>
          </div>
        ))}
      </div>
    )
  }
  render(<Board />)
  const click = (text: string) => {
    fireEvent.pointerDown(screen.getByText(text), { button: 0, isPrimary: true })
    fireEvent.click(screen.getByText(text))
    return picked.join('')
  }
  return { click }
}

test('a click takes the group, the next one picks the element', () => {
  const { click } = setup('')
  expect(click('a')).toBe('ab')
  expect(click('a')).toBe('a')
  expect(click('b')).toBe('ab')
})

test('an element is picked out of its group also when more is selected', () => {
  expect(setup('abc').click('b')).toBe('b')
})

test('a reaction selects nothing, and with Space held neither does a press', () => {
  const { click } = setup('c')
  expect(click('react a')).toBe('c')
  fireEvent.keyDown(document, { key: ' ', code: 'Space' })
  expect(click('a')).toBe('c')
  fireEvent.keyUp(document, { key: ' ', code: 'Space' })
  expect(click('a')).toBe('ab')
})

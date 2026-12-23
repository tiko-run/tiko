import { fireEvent, render, screen } from '@testing-library/react'
import { ReactFlow, ReactFlowProvider } from '@xyflow/react'
import { beforeAll, expect, test, vi } from 'vitest'
import { TextBar } from '@/canvas/TextBar'
import type { LinkDraft, TextSession } from '@/canvas/text-editing'

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
})

const node = { id: 'n', position: { x: 0, y: 0 }, width: 100, height: 100, data: {} }

function setup(draft: LinkDraft | null = null, extra: Partial<TextSession> = {}) {
  const session: TextSession = {
    id: 'n',
    on: { bold: true, italic: false, strike: false },
    list: 'bullet',
    link: false,
    draft,
    toggle: vi.fn(),
    toggleList: vi.fn(),
    openLink: vi.fn(),
    setLink: vi.fn(() => true),
    removeLink: vi.fn(),
    closeLink: vi.fn(),
    ...extra,
  }
  render(
    <ReactFlowProvider>
      <ReactFlow nodes={[node]} />
      <TextBar
        session={session}
        nameOf={(href) => (href.includes('element=') ? 'Roadmap' : null)}
      />
    </ReactFlowProvider>,
  )
  return session
}
const button = (name: RegExp | string) => screen.getByRole('button', { name })

test('the bar shows the looks at the caret and changes them', () => {
  const session = setup()
  expect(button(/^Bold/).getAttribute('aria-pressed')).toBe('true')
  expect(button('Bulleted list').getAttribute('aria-pressed')).toBe('true')
  fireEvent.click(button(/^Italic/))
  expect(session.toggle).toHaveBeenCalledWith('italic')
  fireEvent.click(button('Numbered list'))
  expect(session.toggleList).toHaveBeenCalledWith('number')
  // The press must leave the focus, and so the selection, in the text.
  expect(fireEvent.pointerDown(button(/^Bold/))).toBe(false)
})

test('a link takes any words, or one of three ready looks', () => {
  const session = setup({ href: '', words: 'the plan', exists: false })
  const address = screen.getByLabelText('Address')
  const words = screen.getByRole<HTMLInputElement>('textbox', { name: 'Text' })
  fireEvent.change(address, { target: { value: 'nonsense:x' } })
  fireEvent.submit(address)
  expect(screen.getByText('Enter a web or mail address.')).toBeTruthy()
  fireEvent.change(address, { target: { value: 'docs.tiko.run/guides/en/x/live?element=1' } })
  fireEvent.click(button('Short'))
  expect(words.value).toBe('docs.tiko.run/…/live')
  fireEvent.click(button('Title'))
  expect(words.value).toBe('Roadmap')
  fireEvent.change(words, { target: { value: 'how we work' } })
  fireEvent.submit(words)
  expect(session.setLink).toHaveBeenCalledWith(
    'https://docs.tiko.run/guides/en/x/live?element=1',
    'how we work',
  )
})

test('an existing link is removed by its button or an empty address', () => {
  const session = setup({ href: 'https://a.dev', words: 'a', exists: true })
  fireEvent.click(button('Remove link'))
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: '' } })
  fireEvent.submit(screen.getByLabelText('Address'))
  expect(session.removeLink).toHaveBeenCalledTimes(2)
})

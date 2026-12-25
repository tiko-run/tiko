import { act, cleanup, render, screen } from '@testing-library/react'
import {
  $getRoot,
  $createParagraphNode,
  $createTextNode,
  FORMAT_TEXT_COMMAND,
  INSERT_LINE_BREAK_COMMAND,
  PASTE_COMMAND,
  type LexicalEditor,
} from 'lexical'
import { StrictMode, type ReactNode } from 'react'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import { RichEditor, type Written } from '@/canvas/nodes/RichEditor'
import { LockedContext } from '@/canvas/readonly'
import { useTextSession, type TextSession } from '@/canvas/text-editing'
import { parseMarks } from '@/lib/marks'

const toast = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast }))

beforeAll(() => {
  // jsdom has no layout and no clipboard events.
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  document.hasFocus = () => true
  globalThis.DragEvent ??= class extends MouseEvent {} as typeof DragEvent
  globalThis.ClipboardEvent ??= class extends Event {} as unknown as typeof ClipboardEvent
})
afterEach(() => {
  cleanup()
  toast.mockClear()
})

let session: TextSession | null = null
function Watch() {
  session = useTextSession()
  return null
}

function setup(markdown: string, { max = 2000, wrap = (node: ReactNode) => node } = {}) {
  const onWrite = vi.fn<(next: Written) => void>()
  const onClose = vi.fn()
  const ui = (locked: boolean) =>
    wrap(
      <LockedContext.Provider value={locked}>
        <Watch />
        <RichEditor
          id="n"
          lines={parseMarks(markdown)}
          maxLength={max}
          placeholder="Note"
          onWrite={onWrite}
          onClose={onClose}
        />
      </LockedContext.Provider>,
    )
  const view = render(ui(false))
  const box = screen.getByRole('textbox')
  const editor = (box as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor
  const run = (work: () => void) => act(() => editor.update(work, { discrete: true }))
  const leave = () => act(() => void box.dispatchEvent(new FocusEvent('blur')))
  return { ...view, onWrite, onClose, editor, box, run, leave, lock: () => view.rerender(ui(true)) }
}

/** Selects words inside one text node. */
function $select(words: string) {
  const text = $getRoot()
    .getAllTextNodes()
    .find((node) => node.getTextContent().includes(words))!
  const at = text.getTextContent().indexOf(words)
  text.select(at, at + words.length)
}
const link = (href: string, words: string) => act(() => void session!.setLink(href, words))
const paste = (editor: LexicalEditor, text: string) =>
  act(() => {
    const event = Object.assign(new Event('paste', { cancelable: true }), {
      clipboardData: { getData: (type: string) => (type === 'text/plain' ? text : '') },
    })
    editor.dispatchCommand(PASTE_COMMAND, event as unknown as ClipboardEvent)
  })

test('opening and leaving writes nothing, whatever the text holds', () => {
  const { leave, onWrite, onClose } = setup('a  **b** \n\n- c\n7. [d](https://a.dev)')
  leave()
  expect(onWrite).not.toHaveBeenCalled()
  expect(onClose).toHaveBeenCalledOnce()
})

test('it works in React’s strict mode, which starts it twice', () => {
  const { leave, onWrite, run } = setup('a b', { wrap: (node) => <StrictMode>{node}</StrictMode> })
  expect(session).not.toBeNull()
  run(() => $select('b'))
  act(() => session!.toggle('bold'))
  leave()
  expect(onWrite).toHaveBeenCalledExactlyOnceWith({ text: 'a b', markdown: 'a **b**' })
})

test('an address pasted over words goes under them; alone it stays an address', () => {
  const { editor, leave, onWrite, run } = setup('read the plan now')
  run(() => $select('the plan'))
  paste(editor, ' https://a.dev/p ')
  run(() => $getRoot().selectEnd())
  paste(editor, 'https://b.dev')
  leave()
  expect(onWrite.mock.calls[0][0].markdown).toBe(
    'read [the plan](https://a.dev/p) nowhttps://b.dev',
  )
})

test('the words and the address of a link change, together or apart', () => {
  const { leave, onWrite, run } = setup('see **[old](https://a.dev)** end')
  run(() => $select('old'))
  act(() => session!.openLink())
  expect(session!.draft).toEqual({ href: 'https://a.dev', words: 'old', exists: true })
  link('https://a.dev', 'the new plan')
  run(() => $select('new'))
  act(() => session!.openLink())
  link('https://b.dev', 'the new plan')
  leave()
  expect(onWrite.mock.calls[0][0]).toEqual({
    text: 'see the new plan end',
    markdown: 'see **[the new plan](https://b.dev)** end',
  })
})

test('a link is taken off its words', () => {
  const { leave, onWrite, run } = setup('see [it](https://a.dev)')
  run(() => $select('it'))
  act(() => session!.removeLink())
  leave()
  expect(onWrite).toHaveBeenCalledWith({ text: 'see it', markdown: undefined })
})

test('the words stop at the limit, also when a composed word crosses it', () => {
  const { editor, leave, onWrite, run } = setup('12345678', { max: 10 })
  run(() => $getRoot().selectEnd().insertText('9'))
  run(() => $getRoot().selectEnd().insertText('abc'))
  expect(editor.read(() => $getRoot().getTextContent())).toBe('123456789')
  expect(toast).toHaveBeenCalledWith('This text holds up to 10 characters', expect.anything())
  const composing = vi.spyOn(editor, 'isComposing').mockReturnValue(true)
  run(() => $getRoot().selectEnd().insertText('你好吗'))
  composing.mockReturnValue(false)
  leave()
  expect(onWrite.mock.calls.at(-1)![0].text).toBe('123456789')
})

test('looks and links the marks cannot hold do not show only to vanish', () => {
  const { editor, run } = setup('a')
  run(() => {
    const text = $createTextNode('b').toggleFormat('underline').toggleFormat('bold')
    $getRoot().append($createParagraphNode().append(text.setStyle('color: red')))
  })
  act(() => void editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'code'))
  const seen = editor.read(() => $getRoot().getAllTextNodes().at(-1)!)
  expect(editor.read(() => [seen.hasFormat('underline'), seen.hasFormat('bold')])).toEqual([
    false,
    true,
  ])
  expect(editor.read(() => seen.getStyle())).toBe('')
})

test('a lock closes the editor; a change of looks alone is said to be lost too', () => {
  const { lock, onClose, onWrite, run } = setup('a b')
  run(() => $select('b'))
  act(() => session!.toggle('italic'))
  lock()
  expect(onClose).toHaveBeenCalled()
  expect(onWrite).not.toHaveBeenCalled()
  expect(toast.mock.calls[0][0]).toBe('Locked while you were typing')
})

test('an editor that goes without a blur, as far out, keeps the words', () => {
  const { onWrite, run, unmount } = setup('a')
  run(() => $getRoot().selectEnd().insertText(' b'))
  unmount()
  expect(onWrite).toHaveBeenCalledWith({ text: 'a b', markdown: undefined })
})

test('Shift+Enter in an item begins the next one, as it is saved', () => {
  const { editor, leave, onWrite, run } = setup('- ab')
  run(() => void $getRoot().getAllTextNodes()[0].select(1, 1))
  act(() => void editor.dispatchCommand(INSERT_LINE_BREAK_COMMAND, false))
  leave()
  expect(onWrite.mock.calls[0][0].markdown).toBe('- a\n- b')
})

test('focus that goes on from the tools ends the editing; back to the words it does not', async () => {
  const { box, onClose, onWrite, run } = setup('a')
  const tools = document.body.appendChild(document.createElement('div'))
  tools.setAttribute('data-text-tools', '')
  const [tool, next, outside] = [0, 1, 2].map(() => document.createElement('button'))
  tools.append(tool, next)
  document.body.append(outside)
  const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 5)))
  box.tabIndex = 0
  run(() => void $getRoot().selectEnd().insertText('b'))
  for (const to of [tool, next, box, tool]) {
    act(() => to.focus())
    await settle()
    expect(onClose).not.toHaveBeenCalled()
  }
  act(() => outside.focus())
  await settle()
  expect(onWrite).toHaveBeenCalledExactlyOnceWith({ text: 'ab', markdown: undefined })
  expect(onClose).toHaveBeenCalledOnce()
  tools.remove()
  outside.remove()
})

test('stored marks that grow past the limit when written anew are left alone', () => {
  const { leave, onWrite } = setup(`**${'['.repeat(5000)}**`, { max: 5000 })
  leave()
  expect(onWrite).not.toHaveBeenCalled()
  expect(toast).not.toHaveBeenCalled()
})

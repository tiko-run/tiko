import { createEmptyHistoryState, registerHistory } from '@lexical/history'
import { $createLinkNode, $isLinkNode, $toggleLink, LinkNode } from '@lexical/link'
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListItemNode,
  ListNode,
  registerList,
  REMOVE_LIST_COMMAND,
} from '@lexical/list'
import { registerRichText } from '@lexical/rich-text'
import { $restoreEditorState } from '@lexical/utils'
import {
  $createParagraphNode,
  $createTextNode,
  $findMatchingParent,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $selectAll,
  COMMAND_PRIORITY_CRITICAL,
  createEditor,
  FORMAT_TEXT_COMMAND,
  INDENT_CONTENT_COMMAND,
  INSERT_LINE_BREAK_COMMAND,
  INSERT_PARAGRAPH_COMMAND,
  mergeRegister,
  PASTE_COMMAND,
  RootNode,
  TextNode,
  type ElementNode,
  type LexicalEditor,
  type LexicalNode,
  type TextFormatType,
} from 'lexical'
import { useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { LOOKS } from '@/canvas/nodes/MarkedText'
import {
  endTextSession,
  setTextSession,
  TEXT_TOOLS,
  type LinkDraft,
  type TextSession,
} from '@/canvas/text-editing'
import { useLockedOut } from '@/canvas/useLockedOut'
import { addressesIn } from '@/lib/board-links'
import {
  hasMarks,
  parseMarks,
  plainOf,
  safeHref,
  writeMarks,
  type Line,
  type Mark,
  type Span,
} from '@/lib/marks'
import { cn } from '@/lib/utils'

export type Written = { text: string; markdown: string | undefined }

// Mirrors MARKDOWN_MAX in backend/app/domain/boards.py.
const MARKDOWN_MAX = 10_000
const FORMAT: Record<Mark, TextFormatType> = {
  strike: 'strikethrough',
  bold: 'bold',
  italic: 'italic',
}
const MARKS = Object.keys(FORMAT) as Mark[]
const ITEM = /^(?:- |(\d{1,3})\. )$/
// A whole address and nothing else: what a browser copies from its address field.
const LONE_ADDRESS = /^(?:https?:\/\/|mailto:)\S+$/i
const WHOLE = /^(?:https?:\/\/|mailto:)/i
// Looks a paste may bring that have no mark: they would vanish on the way out.
const FOREIGN: TextFormatType[] = [
  'underline',
  'code',
  'highlight',
  'subscript',
  'superscript',
  'lowercase',
  'uppercase',
  'capitalize',
]

function $fill(lines: Line[]) {
  const root = $getRoot().clear()
  let list: ListNode | null = null
  for (const line of lines) {
    const type = line.list
    const block: ElementNode = type ? $createListItemNode() : $createParagraphNode()
    for (const span of line.spans) {
      const text = $createTextNode(span.text)
      for (const mark of MARKS) if (span[mark]) text.toggleFormat(FORMAT[mark])
      if (span.href === undefined) block.append(text)
      else {
        const last = block.getLastChild()
        if ($isLinkNode(last) && last.getURL() === span.href) last.append(text)
        else block.append($createLinkNode(span.href).append(text))
      }
    }
    if (!type) {
      list = null
      root.append(block)
      continue
    }
    const tag = type === 'number' ? 'number' : 'bullet'
    const follows: boolean =
      list?.getListType() === tag &&
      (tag === 'bullet' || line.n === list.getStart() + list.getChildrenSize())
    if (!list || !follows) {
      list = $createListNode(tag, line.n ?? 1)
      root.append(list)
    }
    list.append(block)
  }
  if (root.isEmpty()) root.append($createParagraphNode())
}

/** Where a link leads, or nothing for one the marks cannot hold, as a page's own `/path`. */
const hrefOf = (link: LinkNode) =>
  WHOLE.test(link.getURL()) ? (safeHref(link.getURL()) ?? undefined) : undefined

function $read(): Line[] {
  const lines: Line[] = []
  let line: Line = { spans: [] }
  const inline = (node: LexicalNode, href?: string) => {
    if ($isLineBreakNode(node)) {
      lines.push(line)
      line = { spans: [] }
    } else if ($isTextNode(node)) {
      const span: Span = { text: node.getTextContent() }
      for (const mark of MARKS) if (node.hasFormat(FORMAT[mark])) span[mark] = true
      if (href !== undefined) span.href = href
      line.spans.push(span)
    } else if ($isLinkNode(node)) {
      const to = hrefOf(node)
      node.getChildren().forEach((child) => inline(child, to))
    } else if ($isElementNode(node)) node.getChildren().forEach((child) => inline(child, href))
  }
  const block = (node: LexicalNode) => {
    if (!$isListNode(node)) {
      inline(node)
      lines.push(line)
      line = { spans: [] }
      return
    }
    let n = node.getStart()
    for (const item of node.getChildren()) {
      if (!$isListItemNode(item)) continue
      // A list inside a list, as a paste may bring, comes out on one level.
      const nested = item.getChildren().filter($isListNode)
      const own = item.getChildren().filter((child) => !$isListNode(child))
      if (own.length || !nested.length) {
        line = node.getListType() === 'number' ? { list: 'number', n: n++, spans: [] } : line
        if (!line.list) line = { list: 'bullet', spans: [] }
        own.forEach((child) => inline(child))
        lines.push(line)
        line = { spans: [] }
      }
      nested.forEach(block)
    }
  }
  $getRoot().getChildren().forEach(block)
  return lines
}

function written(lines: Line[]): Written {
  const text = plainOf(lines)
  if (!hasMarks(lines)) return { text, markdown: undefined }
  const markdown = writeMarks(lines)
  // The words win: marks that would not read back as them are left out.
  return { text, markdown: plainOf(parseMarks(markdown)) === text ? markdown : undefined }
}

const $linkAt = () => {
  const selection = $getSelection()
  if (!$isRangeSelection(selection)) return null
  const ends = [selection.anchor, selection.focus].map((point) =>
    $findMatchingParent(point.getNode(), $isLinkNode),
  )
  return $isLinkNode(ends[0]) && ends[0].is(ends[1]) ? ends[0] : null
}

/** With the caret in a bare address, selects all of it, so the form is about the address. */
function $selectAddress() {
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return
  const node = selection.anchor.getNode()
  if (!$isTextNode(node)) return
  const at = selection.anchor.offset
  const found = addressesIn(node.getTextContent()).find(
    (one) => at >= one.at && at <= one.at + one.address.length,
  )
  if (found) node.select(found.at, found.at + found.address.length)
}

/** `- ` or `1. ` typed at the start of a line begins a list. */
function $beginList(node: TextNode) {
  const parent = node.getParent()
  if (!$isParagraphNode(parent) || !node.isSimpleText() || node.getPreviousSibling()) return
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return
  if (!selection.anchor.getNode().is(node)) return
  const sign = node.getTextContent().slice(0, selection.anchor.offset)
  const item = ITEM.exec(sign)
  if (!item) return
  const list = $createListNode(item[1] ? 'number' : 'bullet', item[1] ? Number(item[1]) : 1)
  const row = $createListItemNode()
  node.setTextContent(node.getTextContent().slice(sign.length))
  row.append(...parent.getChildren())
  list.append(row)
  parent.replace(list)
  row.selectStart()
}

type Props = {
  id: string
  lines: Line[]
  maxLength: number
  placeholder: string
  className?: string
  onWrite: (next: Written) => void
  onClose: () => void
  /** After every change, for a note that fits its font to the text. */
  onChange?: () => void
  /** A change was taken back: the words are at their limit. */
  onLimit?: () => void
}

/** The text of an element being edited, with looks, links and lists. */
export function RichEditor(props: Props) {
  const { id, maxLength, placeholder, className } = props
  const root = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  const [initial] = useState(() => written(props.lines))
  const [words, setWords] = useState(initial.text)
  const unsaved = useRef<() => boolean>(() => false)
  // Set once the editing is over, so nothing is written after a lock or twice.
  const over = useRef(false)
  const save = useRef(() => {})

  useLayoutEffect(() => {
    // Development runs this twice; the second editor starts afresh.
    over.current = false
    const element = root.current!
    const editor: LexicalEditor = createEditor({
      namespace: 'tiko-text',
      nodes: [LinkNode, ListNode, ListItemNode],
      theme: {
        paragraph: 'm-0',
        link: 'text-link underline decoration-1 underline-offset-2',
        list: { ul: 'text-list list-disc', ol: 'text-list list-decimal' },
        text: { bold: LOOKS.bold, italic: LOOKS.italic, strikethrough: LOOKS.strike },
      },
      onError: (error) => {
        throw error
      },
    })
    let kept = initial
    // Through the editor, not its last state: a key pressed just now may still be on its way in.
    const current = () => editor.read(() => written($read()))
    unsaved.current = () => {
      const now = current()
      return now.text !== kept.text || now.markdown !== kept.markdown
    }
    save.current = () => {
      if (over.current) return
      const now = current()
      // A word may still be in composition when the editor goes: past the limit it stays out.
      const read = now.text.length > most() ? within.read(() => written($read())) : now
      // Compared as read: marks written anew may be longer than the ones that were stored.
      if (read.text === kept.text && read.markdown === kept.markdown) return
      kept = read
      const next = { ...read }
      if (next.markdown && next.markdown.length > MARKDOWN_MAX) {
        toast('The formatting is too long to keep', { description: 'The words are saved.' })
        next.markdown = undefined
      }
      latest.current.onWrite(next)
    }
    const close = () => {
      if (over.current) return
      save.current()
      over.current = true
      latest.current.onClose()
    }

    // The last state inside the limit, and its length: a text longer than the limit, as one an
    // agent wrote, may shrink but not grow.
    let within = editor.getEditorState()
    let length = initial.text.length
    const most = () => Math.max(maxLength, length)

    let draft: LinkDraft | null = null
    const openLink = () => {
      editor.update(
        () => {
          $selectAddress()
          const link = $linkAt()
          const selected = $getSelection()?.getTextContent() ?? ''
          const bare = safeHref(selected)
          draft = link
            ? { href: link.getURL(), words: link.getTextContent(), exists: true }
            : {
                href: LONE_ADDRESS.test(selected.trim()) && bare ? bare : '',
                words: selected.replace(/\s*\n\s*/g, ' '),
                exists: false,
              }
        },
        { discrete: true },
      )
      publish()
    }
    const closeLink = () => {
      draft = null
      publish()
      editor.focus()
    }
    const setLink = (href: string, text: string) => {
      const before = editor.getEditorState()
      // Words nobody touched stay as they are, with their looks, lines and spaces.
      const same = draft !== null && text === draft.words && text.trim() !== ''
      editor.update(
        () => {
          const link = $linkAt()
          const label = text.trim() || href
          if (link) {
            link.setURL(href)
            if (!same) {
              const old = link.getChildren()
              const look = $isTextNode(old[0]) ? old[0].getFormat() : 0
              // The new words first: a link left empty for a moment is taken out of the text.
              link.append($createTextNode(label).setFormat(look))
              old.forEach((child) => child.remove())
            }
            link.selectEnd()
            return
          }
          const selection = $getSelection()
          if (!$isRangeSelection(selection)) return
          if (!selection.isCollapsed() && same) {
            $toggleLink(href)
            return
          }
          const node = $createTextNode(label).setFormat(selection.format)
          selection.insertNodes([$createLinkNode(href).append(node)])
        },
        { discrete: true },
      )
      const next = current()
      if (next.text.length > most() || (next.markdown?.length ?? 0) > MARKDOWN_MAX) {
        editor.setEditorState(before)
        toast('The link does not fit', { description: 'The text is at its limit.' })
        return false
      }
      closeLink()
      return true
    }
    const removeLink = () => {
      editor.update(() => {
        const link = $linkAt()
        if (!link) return
        for (const child of link.getChildren()) link.insertBefore(child)
        link.remove()
      })
      closeLink()
    }
    function publish() {
      if (over.current) return
      const state = editor.getEditorState().read(() => {
        const selection = $getSelection()
        const range = $isRangeSelection(selection) ? selection : null
        const item = range && $findMatchingParent(range.anchor.getNode(), $isListNode)
        return {
          on: Object.fromEntries(
            MARKS.map((mark) => [mark, range?.hasFormat(FORMAT[mark]) ?? false]),
          ) as Record<Mark, boolean>,
          list: $isListNode(item)
            ? item.getListType() === 'number'
              ? ('number' as const)
              : ('bullet' as const)
            : undefined,
          link: $linkAt() !== null,
        }
      })
      const session: TextSession = {
        id,
        ...state,
        draft,
        toggle: (mark) => void editor.dispatchCommand(FORMAT_TEXT_COMMAND, FORMAT[mark]),
        toggleList: (list) =>
          void editor.dispatchCommand(
            state.list === list
              ? REMOVE_LIST_COMMAND
              : list === 'number'
                ? INSERT_ORDERED_LIST_COMMAND
                : INSERT_UNORDERED_LIST_COMMAND,
            undefined,
          ),
        openLink,
        setLink,
        removeLink,
        closeLink,
      }
      setTextSession(session)
    }

    editor.setRootElement(element)
    editor.update(() => $fill(latest.current.lines), { discrete: true, tag: 'history-merge' })
    within = editor.getEditorState()
    const unregister = mergeRegister(
      registerRichText(editor),
      registerList(editor),
      registerHistory(editor, createEmptyHistoryState(), 300),
      editor.registerNodeTransform(TextNode, $beginList),
      // Underline, code and the like have no mark: they would vanish on the way out.
      editor.registerCommand(
        FORMAT_TEXT_COMMAND,
        (format) => !Object.values(FORMAT).includes(format),
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(INDENT_CONTENT_COMMAND, () => true, COMMAND_PRIORITY_CRITICAL),
      // The marks have no second line in an item: Shift+Enter begins the next one.
      editor.registerCommand(
        INSERT_LINE_BREAK_COMMAND,
        () => {
          const selection = $getSelection()
          if (!$isRangeSelection(selection)) return false
          if (!$findMatchingParent(selection.anchor.getNode(), $isListItemNode)) return false
          return editor.dispatchCommand(INSERT_PARAGRAPH_COMMAND, undefined)
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        PASTE_COMMAND,
        (event) => {
          const text =
            'clipboardData' in event ? (event.clipboardData?.getData('text/plain') ?? '') : ''
          const href = LONE_ADDRESS.test(text.trim()) ? safeHref(text) : null
          const selection = $getSelection()
          if (!href || !$isRangeSelection(selection)) return false
          event.preventDefault()
          // Over words the address goes under them; alone it stays as it is, a link shown short.
          if (selection.isCollapsed() || !selection.getTextContent().trim())
            selection.insertText(text.trim())
          else $toggleLink(href)
          return true
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerNodeTransform(RootNode, () => {
        // A letter still being composed is judged when it is finished.
        if (editor.isComposing()) return
        if (plainOf($read()).length <= most()) return
        $restoreEditorState(editor, within)
        if (latest.current.onLimit) latest.current.onLimit()
        else toast(`This text holds up to ${maxLength} characters`, { id: 'text-limit' })
      }),
      editor.registerNodeTransform(TextNode, (node) => {
        for (const format of FOREIGN) if (node.hasFormat(format)) node.toggleFormat(format)
        if (node.getStyle()) node.setStyle('')
      }),
      editor.registerNodeTransform(LinkNode, (link) => {
        if (hrefOf(link) !== undefined) return
        for (const child of link.getChildren()) link.insertBefore(child)
        link.remove()
      }),
      editor.registerUpdateListener(({ editorState, dirtyElements, dirtyLeaves }) => {
        publish()
        // A caret that only moved changed nothing.
        if (!dirtyElements.size && !dirtyLeaves.size) return
        const next = editorState.read(() => plainOf($read()))
        if (next.length <= most()) {
          within = editorState
          length = next.length
        }
        element.toggleAttribute('data-empty', next === '')
        setWords(next)
        latest.current.onChange?.()
      }),
    )

    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      if (event.key === 'Escape') {
        event.preventDefault()
        element.blur()
      } else if (mod && !event.shiftKey && key === 'k') {
        event.preventDefault()
        openLink()
      } else if (mod && event.shiftKey && key === 'x') {
        event.preventDefault()
        editor.dispatchCommand(FORMAT_TEXT_COMMAND, 'strikethrough')
      }
    }
    const onBlur = (event: FocusEvent) => {
      const to = event.relatedTarget
      if (to instanceof Element && to.closest(`[${TEXT_TOOLS}]`)) return
      // Another window, perhaps for an address to paste: the words are saved, the caret stays.
      if (!document.hasFocus()) return save.current()
      if (draft === null) close()
    }
    const inEditing = (at: Element | null) =>
      element.contains(at) || Boolean(at?.closest(`[${TEXT_TOOLS}]`))
    let left: ReturnType<typeof setTimeout> | undefined
    const onToolsLeft = (event: FocusEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest(`[${TEXT_TOOLS}]`)) return
      clearTimeout(left)
      // The link form goes before the caret is back in the words: judged once the focus has landed.
      left = setTimeout(() => {
        if (inEditing(document.activeElement)) return
        if (!document.hasFocus()) return save.current()
        if (draft === null) close()
      })
    }
    document.addEventListener('focusout', onToolsLeft)
    element.addEventListener('keydown', onKeyDown)
    element.addEventListener('blur', onBlur)
    editor.update(() => void $selectAll(), { discrete: true, tag: 'history-merge' })
    element.toggleAttribute('data-empty', initial.text === '')
    editor.focus()
    publish()
    return () => {
      clearTimeout(left)
      document.removeEventListener('focusout', onToolsLeft)
      element.removeEventListener('keydown', onKeyDown)
      element.removeEventListener('blur', onBlur)
      // Zoomed far out or scrolled away, the editor goes without a blur; the words are kept.
      save.current()
      over.current = true
      unregister()
      editor.setRootElement(null)
      endTextSession(id)
    }
    // One editor for one editing: what changes meanwhile is read through `latest`.
  }, [id, initial, maxLength])

  useLockedOut(
    true,
    words,
    () => unsaved.current(),
    () => {
      over.current = true
      latest.current.onClose()
    },
  )

  return (
    <div
      ref={root}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline
      aria-label={placeholder}
      data-placeholder={placeholder}
      spellCheck
      className={cn('rich-text nodrag nopan nowheel w-full cursor-text outline-none', className)}
    />
  )
}

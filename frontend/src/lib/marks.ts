import { addressAt, addressesIn } from '@/lib/board-links'

/**
 * The marks a text on the board may carry (spec 068): `**bold**`, `*italic*`, `~~struck~~`,
 * `[words](address)`, items that start with `- ` or `1. `, and a backslash before a literal mark.
 * Mirrored in backend/app/domain/marks.py, checked by marks.fixtures.json.
 */

export type Mark = 'strike' | 'bold' | 'italic'
export type Span = { text: string; strike?: true; bold?: true; italic?: true; href?: string }
export type Line = { list?: 'bullet' | 'number'; n?: number; spans: Span[] }

// Outermost first, so one text is always written one way.
const ORDER: Mark[] = ['strike', 'bold', 'italic']
const SIGN: Record<Mark, string> = { strike: '~~', bold: '**', italic: '*' }
const ESCAPED = '\\*~[]-.'
const ITEM = /^(?:(- )|(\d{1,3})\. )/
const HREF = /^(?:https?:\/\/|mailto:)[^\s<>"()]+$/i
const space = (char: string | undefined) => char === undefined || /\s/.test(char)

type Item =
  | { kind: 'text'; text: string }
  | { kind: 'link'; href: string; inner: Item[] }
  | { kind: 'mark'; mark: Mark; close: boolean; paired: boolean; run: number }

/** One line cut into text, links and marks; a mark without its pair stays `paired: false`. */
function scan(line: string, inLink: boolean): Item[] {
  const items: Item[] = []
  const open = new Map<Mark, Extract<Item, { kind: 'mark' }>>()
  let text = ''
  const flush = () => {
    if (text) items.push({ kind: 'text', text })
    text = ''
  }
  const escapes = (at: number) =>
    line[at] === '\\' && at + 1 < line.length && ESCAPED.includes(line[at + 1])
  // The next closing sign from every place, found once: a wall of brackets stays linear.
  const closes: number[] = []
  const ends: number[] = []
  if (!inLink && line.includes('](')) {
    const literal = new Set<number>()
    for (let i = 0; i < line.length; i++) if (escapes(i)) literal.add(++i)
    let close = -1
    let end = -1
    for (let i = line.length - 1; i >= 0; i--) {
      if (line[i] === ']' && !literal.has(i)) close = i
      if (line[i] === ')') end = i
      closes[i] = close
      ends[i] = end
    }
  }
  // By closing bracket: many opening ones may share one long address.
  const targets = new Map<number, string | null>()
  const link = (at: number) => {
    const close = closes[at + 1] ?? -1
    if (close <= at + 1 || line[close + 1] !== '(') return null
    const end = ends[close + 2] ?? -1
    if (!targets.has(close)) {
      const target = line.slice(close + 2, Math.max(end, 0))
      targets.set(close, HREF.test(target) ? target : null)
    }
    const href = targets.get(close)
    if (!href) return null
    const words = line.slice(at + 1, close)
    return words.trim() ? { words, href, next: end + 1 } : null
  }
  const mark = (which: Mark, run: number, canClose: boolean, canOpen: boolean) => {
    const opener = open.get(which)
    if (opener) {
      if (!canClose || opener.run === run) return false
      flush()
      opener.paired = true
      items.push({ kind: 'mark', mark: which, close: true, paired: true, run })
      // Marks opened inside and not closed by now are plain signs.
      const later = [...open.keys()]
      for (const other of later.slice(later.indexOf(which))) open.delete(other)
      return true
    }
    if (!canOpen) return false
    flush()
    const item: Item = { kind: 'mark', mark: which, close: false, paired: false, run }
    items.push(item)
    open.set(which, item)
    return true
  }

  let i = 0
  while (i < line.length) {
    const char = line[i]
    // Looked for where the reading is: an address inside a link is not one of the text's own.
    const address = inLink ? '' : addressAt(line, i)
    if (address) {
      text += address
      i += address.length
      continue
    }
    if (escapes(i)) {
      text += line[i + 1]
      i += 2
      continue
    }
    const found = char === '[' && !inLink ? link(i) : null
    if (found) {
      flush()
      items.push({ kind: 'link', href: found.href, inner: scan(found.words, true) })
      i = found.next
      continue
    }
    if (char !== '*' && char !== '~') {
      text += char
      i++
      continue
    }
    let end = i
    while (line[end] === char) end++
    let left = end - i
    const canClose = !space(line[i - 1])
    const canOpen = !space(line[end])
    while (left > 0) {
      let took = 0
      if (char === '~') {
        if (left >= 2 && mark('strike', i, canClose, canOpen)) took = 2
      } else {
        // The mark opened last closes first.
        const last = [...open.keys()].filter((m) => m !== 'strike').at(-1)
        const tries: Mark[] =
          last === 'italic' ? ['italic', 'bold'] : left >= 2 ? ['bold', 'italic'] : ['italic']
        for (const which of tries) {
          const size = SIGN[which].length
          if (left >= size && mark(which, i, canClose, canOpen)) {
            took = size
            break
          }
        }
      }
      if (!took) {
        text += char.repeat(left)
        break
      }
      left -= took
    }
    i = end
  }
  flush()
  return items
}

function spansOf(items: Item[]): Span[] {
  const spans: Span[] = []
  const walk = (list: Item[], outer: ReadonlySet<Mark>, href?: string) => {
    const on = new Set(outer)
    const add = (text: string) => {
      const span: Span = { text }
      for (const mark of ORDER) if (on.has(mark)) span[mark] = true
      if (href !== undefined) span.href = href
      const last = spans.at(-1)
      if (last && sameLook(last, span)) last.text += text
      else spans.push(span)
    }
    for (const item of list) {
      if (item.kind === 'text') add(item.text)
      else if (item.kind === 'link') walk(item.inner, on, item.href)
      else if (!item.paired) add(SIGN[item.mark])
      else if (item.close) {
        // A mark that is on around the link too stays on.
        if (!outer.has(item.mark)) on.delete(item.mark)
      } else on.add(item.mark)
    }
  }
  walk(items, new Set())
  return spans
}

const sameLook = (a: Span, b: Span) =>
  a.href === b.href && ORDER.every((mark) => Boolean(a[mark]) === Boolean(b[mark]))

/** A text with marks as lines of looks. */
export function parseMarks(markdown: string): Line[] {
  return markdown.split('\n').map((line) => {
    const item = ITEM.exec(line)
    const spans = spansOf(scan(item ? line.slice(item[0].length) : line, false))
    if (!item) return { spans }
    return item[1] ? { list: 'bullet', spans } : { list: 'number', n: Number(item[2]), spans }
  })
}

const signOf = (line: Line) =>
  line.list === 'bullet' ? '- ' : line.list === 'number' ? `${line.n ?? 1}. ` : ''

/** The words alone; a list keeps its signs, so it reads as one in plain text too. */
export const plainOf = (lines: Line[]) =>
  lines.map((line) => signOf(line) + line.spans.map((s) => s.text).join('')).join('\n')

/** Whether anything in the lines needs marks to show. */
export const hasMarks = (lines: Line[]) =>
  lines.some((l) => l.list || l.spans.some((s) => s.href || s.bold || s.italic || s.strike))

/**
 * The formatted lines of an element, or null when it is plain: without marks, or with marks of
 * other words, as after an edit by someone whose tiko does not know them.
 */
export function formattedLines(text: string, markdown: string | undefined): Line[] | null {
  if (!markdown) return null
  const lines = parseMarks(markdown)
  return plainOf(lines) === text ? lines : null
}

const escape = (text: string) => text.replace(/[\\*~[\]]/g, '\\$&')
const encode = (href: string) =>
  href.replace(/[\s<>"()]/g, (c) => (c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c)))

/** An address the marks can hold, or null: only web pages and mail. */
export function safeHref(address: string): string | null {
  const typed = address.trim()
  const full = /^[a-z][a-z\d+.-]*:/i.test(typed) && !/^[^:/]+:\d/.test(typed)
  const href = encode(full ? typed : `https://${typed}`)
  return typed && HREF.test(href) && URL.canParse(href) ? href : null
}

type Unit = { marks: Set<Mark>; write: (next: Unit | undefined) => string; blank: boolean }

/** The spans cut into words and the space between them. */
const pieces = (spans: Span[]) =>
  spans.flatMap((span) =>
    (span.text.match(/\s+|\S+/g) ?? []).map((text) => ({
      text,
      blank: space(text[0]),
      marks: new Set(ORDER.filter((mark) => span[mark])),
    })),
  )

function join(units: Unit[]) {
  let out = ''
  const stack: Mark[] = []
  const unwind = (keep: number) => {
    while (stack.length > keep) out += SIGN[stack.pop()!]
  }
  units.forEach((unit, i) => {
    // Space takes what goes on after it: a mark neither opens before a space nor closes after one.
    const looks = unit.blank ? units.slice(i).find((other) => !other.blank) : unit
    const wanted = ORDER.filter((mark) => looks?.marks.has(mark))
    let keep = 0
    while (keep < stack.length && stack[keep] === wanted[keep]) keep++
    unwind(keep)
    for (const mark of unit.blank ? [] : wanted.slice(keep)) {
      out += SIGN[mark]
      stack.push(mark)
    }
    out += unit.write(units[i + 1])
  })
  unwind(0)
  return out
}

/** A word, with a bare address left as it is where it reads back the same. */
function word(text: string, next: Unit | undefined) {
  let out = ''
  let from = 0
  for (const { at, address } of addressesIn(text)) {
    out += escape(text.slice(from, at))
    from = at + address.length
    // An address runs to the next space, so nothing with a mark may follow it before one.
    const alone =
      (!next || next.blank) && !address.endsWith('~') && !/[\\*~[\]]/.test(text.slice(from))
    out += alone ? address : `[${escape(address)}](${encode(address)})`
  }
  return out + escape(text.slice(from))
}

/** Spans with each bare address that changes looks on its way made a link: marks cannot cut one. */
function wholeAddresses(spans: Span[]): Span[] {
  const text = spans.map((span) => (span.href === undefined ? span.text : ' ')).join('')
  const found = addressesIn(text).filter(({ address }) => URL.canParse(address))
  let start = 0
  return spans.flatMap((span) => {
    if (span.href !== undefined) {
      start++
      return span
    }
    const from = start
    const to = (start += span.text.length)
    const out: Span[] = []
    let at = from
    for (const one of found) {
      const end = one.at + one.address.length
      const cut = one.at < to && end > from && (one.at < from || end > to)
      if (!cut) continue
      const [a, b] = [Math.max(one.at, from), Math.min(end, to)]
      if (a > at) out.push({ ...span, text: text.slice(at, a) })
      out.push({ ...span, text: text.slice(a, b), href: one.address })
      at = b
    }
    if (at < to) out.push({ ...span, text: text.slice(at, to) })
    return out
  })
}

function writeLine(spans: Span[]) {
  const units: Unit[] = []
  let i = 0
  const all = wholeAddresses(spans.filter((span) => span.text))
  while (i < all.length) {
    const { href } = all[i]
    let end = i
    while (end < all.length && all[end].href === href) end++
    const run = all.slice(i, end)
    i = end
    if (href === undefined || !run.some((span) => span.text.trim())) {
      for (const piece of pieces(run.map((span) => ({ ...span, href: undefined }))))
        units.push({
          marks: piece.marks,
          blank: piece.blank,
          write: (next) => (piece.blank ? piece.text : word(piece.text, next)),
        })
      continue
    }
    const inner = pieces(run)
    const words = inner.filter((piece) => !piece.blank)
    const shared = new Set(ORDER.filter((mark) => words.every((piece) => piece.marks.has(mark))))
    const text = join(
      inner.map((piece) => ({
        marks: new Set([...piece.marks].filter((mark) => !shared.has(mark))),
        blank: piece.blank,
        write: () => (piece.blank ? piece.text : escape(piece.text)),
      })),
    )
    units.push({ marks: shared, blank: false, write: () => `[${text}](${encode(href)})` })
  }
  return join(units)
}

/** The lines as text with marks; reads back as the same lines. */
export function writeMarks(lines: Line[]): string {
  return lines
    .map((line) => {
      const text = writeLine(line.spans)
      if (line.list) return signOf(line) + text
      // A line of words that only looks like an item.
      return text.replace(/^(\d{1,3})\. /, '$1\\. ').replace(/^- /, '\\- ')
    })
    .join('\n')
}

import { expect, test } from 'vitest'
import cases from '@/lib/marks.fixtures.json'
import {
  formattedLines,
  hasMarks,
  parseMarks,
  plainOf,
  safeHref,
  writeMarks,
  type Line,
  type Span,
} from '@/lib/marks'

test.each(cases)('reads $markdown as the server does', ({ markdown, words, marked }) => {
  const lines = parseMarks(markdown)
  expect([plainOf(lines), hasMarks(lines)]).toEqual([words, marked])
})

test('looks inside looks, and a link among them', () => {
  expect(parseMarks('**a *b*** [c **d**](https://a.dev)')).toEqual([
    {
      spans: [
        { text: 'a ', bold: true },
        { text: 'b', bold: true, italic: true },
        { text: ' ' },
        { text: 'c ', href: 'https://a.dev' },
        { text: 'd', bold: true, href: 'https://a.dev' },
      ],
    },
  ])
})

test('marks of other words are not shown: someone edited the words without them', () => {
  expect(formattedLines('a b', '**a** b')).not.toBeNull()
  expect(formattedLines('a c', '**a** b')).toBeNull()
  expect(formattedLines('a b', undefined)).toBeNull()
})

test('only pages and mail are links, and a bare site gets https', () => {
  expect(safeHref(' docs.tiko.run/api ')).toBe('https://docs.tiko.run/api')
  expect(safeHref('localhost:3000/x')).toBe('https://localhost:3000/x')
  expect(safeHref('http://a.dev/(x) y')).toBe('http://a.dev/%28x%29%20y')
  expect(safeHref('mailto:ann@example.com')).toBe('mailto:ann@example.com')
  for (const bad of ['', '  ', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd'])
    expect(safeHref(bad)).toBeNull()
})

test('whatever is written reads back as the same words and looks', () => {
  let seed = 7
  const pick = <T>(list: T[]) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return list[(seed >> 8) % list.length]
  }
  const bits = [
    'a',
    'b ',
    ' ',
    '*',
    '**',
    '~~',
    '[',
    ']',
    '(',
    ')',
    '\\',
    '- ',
    '1. ',
    'слово',
    ',',
  ]
  bits.push('https://a.dev/x', 'http://b.c/(y)', '](https://c.d)', '\u00a0', '😀')
  const some = [undefined, undefined, true] as const
  const span = (): Span => ({
    text: pick(bits) + pick(bits) + pick(bits),
    bold: pick([...some]),
    italic: pick([...some]),
    strike: pick([...some]),
    href: pick([undefined, undefined, undefined, 'https://a.dev/%28x%29']),
  })
  // Each sign with its looks. Space at the edge of a look may lose it: nothing shows there.
  const looks = (lines: Line[]) =>
    lines.map((l) =>
      l.spans.flatMap((s) =>
        [...s.text].filter((c) => c.trim()).map((c) => [c, s.bold, s.italic, s.strike].join()),
      ),
    )
  for (let i = 0; i < 5000; i++) {
    const spans = [span(), span(), span(), span()]
    const lines = [
      pick<Line>([{ spans }, { list: 'bullet', spans }, { list: 'number', n: 3, spans }]),
    ]
    const back = parseMarks(writeMarks(lines))
    expect(plainOf(back)).toBe(plainOf(lines))
    expect(looks(back)).toEqual(looks(lines))
  }
})

test('a wall of marks is read in time', () => {
  const walls = ['*a'.repeat(5000), '['.repeat(10_000), '[a]('.repeat(2500), '\\'.repeat(10_000)]
  const started = performance.now()
  for (const wall of walls) parseMarks(wall)
  expect(performance.now() - started).toBeLessThan(1000)
})

test('looks on a part of an address keep it whole', () => {
  const spans = [
    { text: 'see https://' },
    { text: 'a.dev', bold: true as const },
    { text: '/x now' },
  ]
  const markdown = writeMarks([{ spans }])
  expect(markdown).toBe('see [https://**a.dev**/x](https://a.dev/x) now')
  expect(plainOf(parseMarks(markdown))).toBe('see https://a.dev/x now')
})

test('an address that ends with a tilde keeps it among looks', () => {
  const markdown = writeMarks([
    { spans: [{ text: 'a', bold: true }, { text: ' https://a.dev/f~' }] },
  ])
  expect(parseMarks(markdown)[0].spans.at(-1)).toEqual({
    text: 'https://a.dev/f~',
    href: 'https://a.dev/f~',
  })
})

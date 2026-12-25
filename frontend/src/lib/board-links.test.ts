import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { followBoardLink, isHere, parseBoardLink, shortAddress, textParts } from '@/lib/board-links'

const here = window.location.origin
const search = () => window.location.search

beforeEach(() => window.history.replaceState(null, '', '/?board=b1'))
afterEach(() => vi.restoreAllMocks())

test('only an address of this tiko that names a board is a board link', () => {
  expect(parseBoardLink(` ${here}/?board=b1&element=n1 `)).toMatchObject({
    board: 'b1',
    element: 'n1',
  })
  expect(parseBoardLink(`${here}/p/tok?element=n1`)).toMatchObject({ token: 'tok', element: 'n1' })
  for (const other of [
    `${here}/`,
    'https://example.com/?board=b1',
    'deploy',
    'javascript:alert(1)',
  ])
    expect(parseBoardLink(other)).toBeNull()
})

test('a link to the open board moves there, one to another board opens it', () => {
  const link = parseBoardLink(`${here}/?board=b1&element=n1`)!
  expect(isHere(link)).toBe(true)
  followBoardLink(link)
  expect(search()).toBe('?board=b1&element=n1')
  followBoardLink(parseBoardLink(`${here}/?board=b2&element=n2`)!)
  expect(search()).toBe('?board=b2&element=n2')
  followBoardLink(parseBoardLink(`${here}/?board=b3`)!)
  expect(search()).toBe('?board=b3')
})

test('text is cut into words and addresses, without the punctuation after them', () => {
  expect(textParts('See https://a.dev/x, then (https://b.dev/y_(z)).')).toEqual([
    { text: 'See ' },
    { text: 'https://a.dev/x', href: 'https://a.dev/x' },
    { text: ', then (' },
    { text: 'https://b.dev/y_(z)', href: 'https://b.dev/y_(z)' },
    { text: ').' },
  ])
  expect(textParts('no links: javascript:alert(1) ftp://a')).toEqual([
    { text: 'no links: javascript:alert(1) ftp://a' },
  ])
  expect(textParts('http:// alone')).toEqual([{ text: 'http:// alone' }])
})

test('an address is shown short', () => {
  expect(shortAddress('https://www.tiko.run/')).toBe('tiko.run')
  expect(shortAddress('https://docs.tiko.run/api')).toBe('docs.tiko.run/api')
  expect(shortAddress('https://docs.tiko.run/guides/en/working-together/live')).toBe(
    'docs.tiko.run/…/live',
  )
  expect(shortAddress('https://example.com/?q=' + 'x'.repeat(80))).toBe('example.com/…')
  expect(shortAddress(`https://${'long.'.repeat(12)}dev/${'p'.repeat(90)}`).length).toBeLessThan(33)
  expect(shortAddress(`${here}/?board=b1&element=n1`)).toBe('Link to an element')
  expect(shortAddress(`${here}/?board=b1`)).toBe('Link to a board')
})

test('a board link carries nothing but the place: no reset or invite beside it', () => {
  const link = parseBoardLink(`${here}/?board=b1&reset=TOKEN&invite=X&element=n1`)!
  expect(link.href).toBe(`${here}/?board=b1&element=n1`)
})

test('quotes and dots around an address stay text, and a wall of brackets is cut fast', () => {
  expect(textParts('«https://b.dev» “https://a.dev/x”…').flatMap((p) => p.href ?? [])).toEqual([
    'https://b.dev',
    'https://a.dev/x',
  ])
  const started = performance.now()
  for (let i = 0; i < 50; i++) textParts('https://a.dev/' + ')'.repeat(5000))
  expect(performance.now() - started).toBeLessThan(500)
})

test('an address cannot draw line breaks or turn the text around', () => {
  expect(shortAddress('https://a.dev/%0A%0AOK')).toBe('a.dev/%0A%0AOK')
  expect(shortAddress('https://a.dev/%E2%80%AEx')).toBe('a.dev/%E2%80%AEx')
  expect(shortAddress('https://a.dev/%D0%B4%D0%BE%D0%BA')).toBe('a.dev/док')
})

test('a tilde at the end of an address in plain words is a part of it', () => {
  expect(textParts('https://a.dev/file~')).toEqual([
    { text: 'https://a.dev/file~', href: 'https://a.dev/file~' },
  ])
})

import { goTo, setElement } from '@/lib/navigation'
import { workspaceInAddress } from '@/lib/workspace'

/** Where an address of this tiko leads: a board or its public page, and one element there. */
export type BoardLink = { board?: string; token?: string; element?: string; href: string }

const PUBLIC = /^\/p\/([^/]+)\/?$/

/** Reads an address of this same tiko that names a board; null for anything else. */
export function parseBoardLink(text: string): BoardLink | null {
  let url: URL
  try {
    url = new URL(text.trim())
  } catch {
    return null
  }
  if (url.origin !== window.location.origin) return null
  const element = url.searchParams.get('element') ?? undefined
  const token = PUBLIC.exec(url.pathname)?.[1]
  if (token) return { token, element, href: rebuilt(url.origin, `/p/${token}`, { element }) }
  const board = url.searchParams.get('board') ?? undefined
  if ((url.pathname !== '/' && !workspaceInAddress(url.pathname)) || !board) return null
  return { board, element, href: rebuilt(url.origin, '/', { board, element }) }
}

// Only what names the place: an invite or a password reset beside it must not ride along unseen.
function rebuilt(origin: string, path: string, parts: Record<string, string | undefined>) {
  const url = new URL(path, origin)
  for (const [name, value] of Object.entries(parts)) if (value) url.searchParams.set(name, value)
  return url.href
}

/** Whether the link leads to the board that is open now. */
export function isHere(link: BoardLink) {
  const here = parseBoardLink(window.location.href)
  return here !== null && here.board === link.board && here.token === link.token
}

/** Follows a link inside tiko: on the open board it moves there, another board opens in place. */
export function followBoardLink(link: BoardLink) {
  if (isHere(link)) {
    if (link.element) setElement(link.element)
  } else if (link.board && parseBoardLink(window.location.href)?.token === undefined) {
    goTo(link.board, { element: link.element })
  } else {
    // A public page is an app of its own, so it is loaded anew, as is the way out of one.
    window.location.assign(link.href)
  }
}

export type TextPart = { text: string; href?: string }

// Mirrored in backend/app/domain/marks.py, checked by marks.fixtures.json.
const ADDRESS = /https?:\/\/[^\s<>"“”«»]+/gi
const AFTER = /[.,;:!?'*’…。，]/
const AFTER_IN_MARKS = /[.,;:!?'*~’…。，]/
const CLOSES: Record<string, string> = { ')': '(', ']': '[' }

/** A sentence's own full stop or bracket right after an address is not a part of it. */
function trimAddress(address: string, after = AFTER) {
  // Counted once: a long run of brackets must not be counted again for each of them.
  const seen: Record<string, number> = { '(': 0, ')': 0, '[': 0, ']': 0 }
  for (const sign of address) if (sign in seen) seen[sign]++
  let end = address.length
  while (end > 0) {
    const last = address[end - 1]
    const opens = CLOSES[last]
    if (opens ? seen[last] <= seen[opens] : !after.test(last)) break
    if (opens) seen[last]--
    end--
  }
  return address.slice(0, end)
}

/** The bare web address that starts at a place of a text with marks, or nothing. */
export function addressAt(text: string, at: number): string {
  if (text[at] !== 'h' && text[at] !== 'H') return ''
  const from = new RegExp(ADDRESS, 'iy')
  from.lastIndex = at
  const found = from.exec(text)
  return found ? trimAddress(found[0], AFTER_IN_MARKS) : ''
}

/** Where the bare web addresses of plain words are. */
export function addressesIn(text: string): { at: number; address: string }[] {
  return [...text.matchAll(ADDRESS)].map((m) => ({ at: m.index, address: trimAddress(m[0]) }))
}

/** The text cut into plain parts and web addresses, in order. */
export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = []
  let from = 0
  for (const { at, address } of addressesIn(text)) {
    if (!URL.canParse(address)) continue
    if (at > from) parts.push({ text: text.slice(from, at) })
    parts.push({ text: address, href: address })
    from = at + address.length
  }
  if (from < text.length) parts.push({ text: text.slice(from) })
  return parts
}

// Under the width of a new text element, so there is room beside a lone link to edit it.
const SHOWN = 32

/** An address as people say it: the site and the end of the path, or what it opens in tiko. */
export function shortAddress(href: string): string {
  const own = parseBoardLink(href)
  if (own) return own.element ? 'Link to an element' : 'Link to a board'
  const url = new URL(href)
  const host = url.host.replace(/^www\./, '')
  const rest = decoded(url.pathname + url.search + url.hash).replace(/\/$/, '')
  if (host.length + rest.length <= SHOWN) return host + rest
  const last = decoded(url.pathname).split('/').filter(Boolean).at(-1)
  if (!last) return `${cut(host, SHOWN - 2)}/…`
  const site = cut(host, SHOWN - 12)
  return `${site}/…/${cut(last, SHOWN - site.length - 3)}`
}

const cut = (text: string, most: number) =>
  text.length > most ? `${text.slice(0, most - 1)}…` : text

function decoded(text: string) {
  try {
    const plain = decodeURIComponent(text)
    // A line break or a mark that turns the text around would let an address dress up as text.
    return /[\s\p{C}]/u.test(plain) ? text : plain
  } catch {
    return text
  }
}

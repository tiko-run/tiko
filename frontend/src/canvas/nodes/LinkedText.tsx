import { memo, useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { followBoardLink, parseBoardLink, shortAddress, textParts } from '@/lib/board-links'

// A press that moves further than this drags the element, and the link stays closed.
const CLICK_SLOP = 4

// Words that name a site, as `bank.com` or `https://bank.com/login` do.
const NAMES_SITE =
  /^\s*(?:https?:\/\/)?(?:[^\s/?#@]+@)?((?:[\p{L}\d-]+\.)+[\p{L}]{2,})(?::\d+)?(?:[/?#]\S*)?\s*$/iu

/** Whether the words name another site than the one the link opens. */
function misleads(words: string, href: string) {
  const named = NAMES_SITE.exec(words)?.[1]
    .toLowerCase()
    .replace(/^www\./, '')
  if (!named || !URL.canParse(href)) return false
  return named !== new URL(href).hostname.replace(/^www\./, '')
}

/** A link in a text; without words of its own it shows its address, short. */
export function TextLink({
  href,
  words,
  children,
}: {
  href: string
  words?: string
  children?: ReactNode
}) {
  const pressed = useRef<{ x: number; y: number } | null>(null)
  const dragged = (event: MouseEvent) => {
    const from = pressed.current
    pressed.current = null
    // Enter on a focused link comes as a click with no press.
    if (!from || event.detail === 0) return false
    return Math.hypot(event.clientX - from.x, event.clientY - from.y) > CLICK_SLOP
  }
  const onClick = (event: MouseEvent) => {
    const placing = event.currentTarget.closest('.react-flow.placing') !== null
    // Shift adds the element to the selection, and a tool places its element, as anywhere on it.
    if (dragged(event) || event.shiftKey || placing) return event.preventDefault()
    event.stopPropagation()
    const own = parseBoardLink(href)
    if (!own || event.metaKey || event.ctrlKey || event.altKey) return
    event.preventDefault()
    followBoardLink(own)
  }
  return (
    <a
      href={parseBoardLink(href)?.href ?? href}
      title={href}
      target="_blank"
      rel="noopener noreferrer"
      draggable={false}
      className="text-link cursor-pointer text-[var(--link,var(--primary))] underline decoration-1 underline-offset-2 hover:decoration-2"
      onPointerDown={(event: PointerEvent) => {
        pressed.current = { x: event.clientX, y: event.clientY }
      }}
      onClick={onClick}
      // The wheel button pans the board; only a press that stayed put opens a tab.
      onAuxClick={(event) => dragged(event) && event.preventDefault()}
      // Two quick clicks open the link; they do not start editing under the new tab.
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {children && words !== undefined && !misleads(words, href) ? children : shortAddress(href)}
    </a>
  )
}

/** Text with its web addresses as short links; what is stored stays the text as typed. */
export const LinkedText = memo(function LinkedText({ text }: { text: string }) {
  // Most elements hold no address: they stay one text node.
  if (!/https?:\/\//i.test(text)) return text
  return textParts(text).map((part, at) =>
    part.href ? <TextLink key={at} href={part.href} /> : part.text,
  )
})

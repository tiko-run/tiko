import { memo, useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { followBoardLink, parseBoardLink, shortAddress, textParts } from '@/lib/board-links'

// A press that moves further than this drags the element, and the link stays closed.
const CLICK_SLOP = 4

// A site named in words: with its scheme or `www.`, or bare, as `bank.com`.
const SITES =
  /(?:https?:\/\/|www\.)[^\s<>"“”«»]+|(?<![\p{L}\p{N}.-])(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}(?![\p{L}\p{N}-])/giu
// Bare names that end like a file are files: "contract.docx", "main.py", "Node.js". `.net` is a
// site far more often, so only ASP.NET passes.
const FILE =
  /^asp\.net$|\.(?:docx?|xlsx?|pptx?|pdf|csv|txt|md|rtf|odt|zip|png|jpe?g|gif|svg|mp[34]|mov|html?|css|jsx?|tsx?|json|ya?ml|xml|toml|py|rb|go|rs|java|kt|php|sh|sql)$/i

function hostOf(address: string) {
  if (!URL.canParse(address)) return ''
  const url = new URL(address)
  const host = url.protocol === 'mailto:' ? (url.pathname.split('@').at(-1) ?? '') : url.hostname
  return host.toLowerCase().replace(/^www\./, '')
}

/** Whether the words name a site other than the one the link opens or a part of it. */
export function misleads(words: string, href: string) {
  const real = hostOf(href)
  // Signs that show nothing could split a name in two.
  const shown = words.replace(/\p{Cf}/gu, '')
  return [...shown.matchAll(SITES)].some(([name]) => {
    const whole = /^https?:/i.test(name)
    if (!whole && !/^www\./i.test(name) && FILE.test(name)) return false
    const named = hostOf(whole ? name : `https://${name}`)
    return named !== '' && named !== real && !real.endsWith(`.${named}`)
  })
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
  // An address from the API may only look like one; its words stay words.
  if (!URL.canParse(href)) return children ?? href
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

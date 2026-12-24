import { memo, type ReactNode } from 'react'
import { LinkedText, TextLink } from '@/canvas/nodes/LinkedText'
import { cn } from '@/lib/utils'
import type { Line, Span } from '@/lib/marks'

export const LOOKS = {
  // Heavier than an element that is bold as a whole.
  bold: 'font-bold',
  italic: 'italic',
  strike: 'line-through',
} as const

const look = (span: Span) =>
  cn(span.bold && LOOKS.bold, span.italic && LOOKS.italic, span.strike && LOOKS.strike)

function Spans({ spans }: { spans: Span[] }) {
  const out: ReactNode[] = []
  let i = 0
  while (i < spans.length) {
    const { href } = spans[i]
    const start = i
    while (i < spans.length && spans[i].href === href) i++
    const run = spans.slice(start, i)
    if (href === undefined) {
      run.forEach((span, at) =>
        out.push(
          <span key={start + at} className={look(span) || undefined}>
            <LinkedText text={span.text} />
          </span>,
        ),
      )
      continue
    }
    out.push(
      <TextLink key={start} href={href} words={run.map((span) => span.text).join('')}>
        {run.map((span, at) => (
          <span key={at} className={look(span) || undefined}>
            {span.text}
          </span>
        ))}
      </TextLink>,
    )
  }
  // An empty line keeps its height.
  return out.length ? out : <br />
}

/** Lines of formatted text; items of one kind in a row make one list. */
export const MarkedText = memo(function MarkedText({ lines }: { lines: Line[] }) {
  const out: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const { list } = lines[i]
    const start = i
    if (!list) {
      out.push(
        <div key={start}>
          <Spans spans={lines[i++].spans} />
        </div>,
      )
      continue
    }
    while (i < lines.length && lines[i].list === list) i++
    const items = lines.slice(start, i).map((line, at) => (
      <li key={at} value={line.n}>
        <Spans spans={line.spans} />
      </li>
    ))
    out.push(
      list === 'number' ? (
        <ol key={start} className="text-list list-decimal">
          {items}
        </ol>
      ) : (
        <ul key={start} className="text-list list-disc">
          {items}
        </ul>
      ),
    )
  }
  return out
})

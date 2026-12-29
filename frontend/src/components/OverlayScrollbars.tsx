import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { cn } from '@/lib/utils'

type Props = {
  /** The scroller; give it `no-scrollbar` so its own bars do not show. */
  target: HTMLElement | null
  /** Where the sideways bar starts, past columns that do not scroll. */
  insetLeft?: number
}

type Metrics = {
  left: number
  top: number
  scrollWidth: number
  scrollHeight: number
  width: number
  height: number
}

const HIDE_MS = 700
const MIN_THUMB = 24
const EDGE = 3
// Clear of rounded corners.
const ENDS = 10

/** Thin bars over the content that show while it scrolls and fade when it rests. */
export function OverlayScrollbars({ target, insetLeft = 0 }: Props) {
  const [m, setM] = useState<Metrics | null>(null)
  const [shown, setShown] = useState(false)
  const [held, setHeld] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    if (!target) return
    const read = () =>
      setM({
        left: target.scrollLeft,
        top: target.scrollTop,
        scrollWidth: target.scrollWidth,
        scrollHeight: target.scrollHeight,
        width: target.clientWidth,
        height: target.clientHeight,
      })
    const onScroll = () => {
      // Sizes come from the observer: reading them here would lay out rows drawn this frame.
      setM((last) => (last ? { ...last, left: target.scrollLeft, top: target.scrollTop } : last))
      setShown(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setShown(false), HIDE_MS)
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(target)
    for (const child of target.children) observer.observe(child)
    // Children added later change the content's size too.
    const added = new MutationObserver(() => {
      for (const child of target.children) observer.observe(child)
      read()
    })
    added.observe(target, { childList: true })
    target.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      observer.disconnect()
      added.disconnect()
      target.removeEventListener('scroll', onScroll)
      window.clearTimeout(timer.current)
    }
  }, [target])

  if (!target || !m) return null
  const visible = shown || held
  return (
    <>
      {m.scrollWidth > m.width + 1 && (
        <Bar
          axis="x"
          track={m.width - insetLeft - ENDS * 2}
          // The fixed columns are not part of what scrolls.
          size={m.width - insetLeft}
          content={m.scrollWidth - insetLeft}
          offset={m.left}
          visible={visible}
          style={{ left: insetLeft + ENDS, right: ENDS, bottom: EDGE }}
          onHold={setHeld}
          onScroll={(to) => (target.scrollLeft = to)}
          onWheel={(dx, dy) => target.scrollBy(dx, dy)}
        />
      )}
      {m.scrollHeight > m.height + 1 && (
        <Bar
          axis="y"
          track={m.height - ENDS * 2}
          size={m.height}
          content={m.scrollHeight}
          offset={m.top}
          visible={visible}
          style={{ top: ENDS, bottom: ENDS, right: EDGE }}
          onHold={setHeld}
          onScroll={(to) => (target.scrollTop = to)}
          onWheel={(dx, dy) => target.scrollBy(dx, dy)}
        />
      )}
    </>
  )
}

function Bar({
  axis,
  track,
  size,
  content,
  offset,
  visible,
  style,
  onHold,
  onScroll,
  onWheel,
}: {
  axis: 'x' | 'y'
  track: number
  size: number
  content: number
  offset: number
  visible: boolean
  style: CSSProperties
  onHold: (held: boolean) => void
  onScroll: (to: number) => void
  onWheel: (dx: number, dy: number) => void
}) {
  const drag = useRef<{ from: number; offset: number } | null>(null)
  const thumb = Math.max((track * size) / content, MIN_THUMB)
  const range = content - size
  const at = range > 0 ? ((track - thumb) * offset) / range : 0
  const pos = (event: PointerEvent) => (axis === 'x' ? event.clientX : event.clientY)
  const release = () => {
    drag.current = null
    onHold(false)
  }
  return (
    <div
      aria-hidden
      className={cn(
        'pointer-events-none absolute z-50 transition-opacity',
        axis === 'x' ? 'h-1.5' : 'w-1.5',
        // Comes at once and leaves slowly, so it never blinks between two flicks.
        visible ? 'opacity-100 duration-(--motion-fast)' : 'opacity-0 duration-(--motion-slow)',
      )}
      style={style}
    >
      <div
        data-thumb
        className={cn(
          // A hair at rest, full width under the pointer; the hit area is the whole 6px.
          'after:bg-foreground/20 hover:after:bg-foreground/45 active:after:bg-foreground/45 absolute after:absolute after:rounded-full after:transition-[inset,background-color] after:content-[""]',
          axis === 'x'
            ? 'inset-y-0 after:inset-x-0 after:top-[3px] after:bottom-0 hover:after:top-0 active:after:top-0'
            : 'inset-x-0 after:inset-y-0 after:right-0 after:left-[3px] hover:after:left-0 active:after:left-0',
          visible && 'pointer-events-auto',
        )}
        style={axis === 'x' ? { left: at, width: thumb } : { top: at, height: thumb }}
        onPointerEnter={() => onHold(true)}
        onPointerLeave={() => !drag.current && onHold(false)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { from: pos(event), offset }
        }}
        onPointerMove={(event) => {
          const start = drag.current
          if (!start || track <= thumb) return
          onScroll(start.offset + ((pos(event) - start.from) * range) / (track - thumb))
        }}
        // The thumb sits outside the scroller, so a wheel over it would scroll what lies behind.
        onWheel={(event) => onWheel(event.deltaX, event.deltaY)}
        onPointerUp={release}
        onPointerCancel={release}
      />
    </div>
  )
}

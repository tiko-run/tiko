import { Minimize2, Puzzle } from 'lucide-react'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { OverlayScrollbars } from '@/components/OverlayScrollbars'
import { Button } from '@/components/ui/button'
import type { ModuleNode } from '@/canvas/types'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ExpandedContext } from '@/modules/expanded'
import { ModuleHostContext } from '@/modules/host-context'
import { findModule, parseContent } from '@/modules/registry'
import { reducedMotion } from '@/canvas/fly'
import { cn } from '@/lib/utils'
import { usePlanning } from '@/planning/context'

type Props = {
  node: ModuleNode
  readOnly: boolean
  onChange: (content: unknown) => void
  /** The view starts folding: the block on the board draws again, to be there when it lands. */
  onFold: () => void
  onClose: () => void
}

type Box = { width: number; height: number }

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement)

const OPENING = { duration: 420, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)' }
const FOLDING = { duration: 280, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)' }
// Past the first rows nobody sees the wave, and a plan of a thousand rows has a thousand bars.
const MAX_BARS = 24

/** The bars in sight stretch out from their start, row after row. */
function growBars(view: HTMLElement) {
  const grow = () => {
    const bars = [...view.querySelectorAll<HTMLElement>('[data-bar]')].slice(0, MAX_BARS)
    bars.forEach((bar, i) =>
      bar.animate(
        [
          { transform: 'scaleX(0.4)', opacity: 0, transformOrigin: '0 50%' },
          { transform: 'none', opacity: 1, transformOrigin: '0 50%' },
        ],
        { ...OPENING, delay: 90 + i * 45, fill: 'backwards' },
      ),
    )
    return bars.length > 0
  }
  if (grow()) return
  // The plan draws once the view knows its size, a render later; seen here before it is painted.
  const watch = new MutationObserver(() => grow() && watch.disconnect())
  watch.observe(view, { childList: true, subtree: true })
  setTimeout(() => watch.disconnect(), 1000)
}

/**
 * Opens the big view out of the module's block on the board, or folds it back into it.
 *
 * The view has its final size at once and only its clip moves, so a plan of a thousand rows is laid
 * out one time. Null when nothing should play: reduced motion, or the block is out of sight.
 */
function unfold(view: HTMLElement, id: string, back: boolean): Animation | null {
  const block = document
    .querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`)
    ?.getBoundingClientRect()
  if (!view.animate || !block || reducedMotion()) return null
  const box = view.getBoundingClientRect()
  const inside = (value: number, size: number) => `${Math.max(0, Math.min(value, size))}px`
  const small = `inset(${inside(block.top - box.top, box.height)} ${inside(box.right - block.right, box.width)} ${inside(box.bottom - block.bottom, box.height)} ${inside(block.left - box.left, box.width)} round 6px)`
  const whole = 'inset(0px 0px 0px 0px round 14px)'
  // The dimming is a sibling of the view: it comes and goes with it, not before or after.
  const dim = document.querySelector<HTMLElement>('[data-slot="dialog-overlay"]')
  if (!back) {
    dim?.animate({ opacity: [0, 1] }, { ...OPENING, easing: 'ease-out' })
    growBars(view)
    return view.animate({ clipPath: [small, whole] }, OPENING)
  }
  dim?.animate({ opacity: [1, 0] }, { ...FOLDING, easing: 'ease-in-out', fill: 'forwards' })
  // It fades as it lands, so the block on the board takes over without a jump.
  return view.animate(
    [
      { clipPath: whole, opacity: 1 },
      { opacity: 1, offset: 0.55 },
      { clipPath: small, opacity: 0 },
    ],
    { ...FOLDING, fill: 'forwards' },
  )
}

/** A module over the dimmed board at full size; it edits the same block the board shows. */
export function ModuleExpanded({ node, readOnly, onChange, onFold, onClose }: Props) {
  const host = useContext(ModuleHostContext)
  const planning = usePlanning()
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const [box, setBox] = useState<Box>({ width: 0, height: 0 })
  const def = findModule(node.data.kind)
  const parsed = def && parseContent(def, node.data.content)

  useEffect(() => {
    if (!scroller) return
    const measure = () => {
      const width = scroller.clientWidth
      const height = scroller.clientHeight
      // Same size, same object: a resize that changes nothing renders nothing.
      setBox((last) => (last.width === width && last.height === height ? last : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [scroller])

  // State, not a ref: the dialog's portal draws the view one render later.
  const [view, setView] = useState<HTMLDivElement | null>(null)
  const closing = useRef(false)
  useLayoutEffect(() => {
    if (view) unfold(view, node.id, false)
  }, [view, node.id])
  const close = () => {
    if (closing.current) return
    closing.current = true
    const folding = view && unfold(view, node.id, true)
    if (folding) {
      onFold()
      void folding.finished.then(onClose, onClose)
    } else onClose()
  }

  if (!def || !parsed?.success) return null
  const Icon = def.Icon ?? Puzzle
  const inset = def.expandedInset?.(parsed.data, planning, box.width) ?? 0

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        ref={setView}
        data-module-expanded
        showCloseButton={false}
        aria-describedby={undefined}
        overlayClassName="bg-black/40 supports-backdrop-filter:backdrop-blur-none"
        // The body takes focus so arrow keys scroll it and no button opens with a ring.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          // From the dialog itself: the scroller state is still empty in this first render.
          ;(event.currentTarget as HTMLElement)
            .querySelector<HTMLElement>('[data-expanded-scroll]')
            ?.focus({ preventScroll: true })
        }}
        // Esc in a field ends the edit there; the view stays open.
        onEscapeKeyDown={(event) => {
          if (typing(event.target)) event.preventDefault()
        }}
        className="bg-card data-[state]:animate-none inset-4 flex w-auto max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-none md:inset-8"
      >
        <header className="flex h-11 shrink-0 items-center gap-1 border-b px-3">
          <Icon className="text-muted-foreground mr-1 size-4 shrink-0" strokeWidth={1.75} />
          <DialogTitle className="mr-2 min-w-0 truncate text-ui font-medium">
            {node.data.title || def.name}
          </DialogTitle>
          {!readOnly && def.Controls && (
            <def.Controls content={parsed.data} onChange={onChange} side="bottom" />
          )}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Collapse"
            title="Collapse (Esc)"
            className="ml-auto"
            onClick={close}
          >
            <Minimize2 strokeWidth={1.75} />
          </Button>
        </header>
        <div className="relative min-h-0 flex-1">
          <div
            ref={setScroller}
            data-expanded-scroll
            tabIndex={-1}
            className="no-scrollbar absolute inset-0 overflow-auto outline-none"
          >
            {/* A viewer scrolls the plan but cannot change it. */}
            <div
              className={cn(
                'w-max min-w-full',
                readOnly && !def.viewerUse && 'pointer-events-none',
              )}
            >
              {scroller && (
                <ExpandedContext.Provider value>
                  <def.View
                    id={node.id}
                    content={parsed.data}
                    width={box.width}
                    height={box.height}
                    selected={!readOnly}
                    expanded
                    onChange={onChange}
                    host={host}
                  />
                </ExpandedContext.Provider>
              )}
            </div>
          </div>
          <OverlayScrollbars target={scroller} insetLeft={inset} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

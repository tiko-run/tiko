import { useEffect, useState, type CSSProperties } from 'react'
import { cn } from '@/lib/utils'

type Dot = 'new' | 'progress' | 'done'
type Spot = { x: number; y: number }
type Thing = Spot & ({ key: string; title: string; dot: Dot } | { note: string; color: string })

// In rems from the middle of the screen, so they stay by the card on a wide one.
const THINGS: Thing[] = [
  { x: -36, y: -18, key: 'ACME-214', title: 'Renew the certificate', dot: 'progress' },
  { x: -32, y: -13, key: 'ACME-198', title: 'Move backups', dot: 'done' },
  { x: -35, y: 1, note: 'Ask Jon before we touch billing', color: 'yellow' },
  { x: -29, y: 14, key: 'ACME-220', title: 'Login page copy', dot: 'new' },
  { x: 22, y: -19, note: 'Ship on Thursday, not Friday', color: 'violet' },
  { x: 18, y: -5, key: 'ACME-231', title: 'Audit log export', dot: 'new' },
  { x: 21, y: 0, key: 'ACME-207', title: 'Slow search', dot: 'progress' },
  { x: 19, y: 9, note: 'Demo went well', color: 'green' },
]
const DOTS: Record<Dot, string> = {
  new: 'bg-status-new-dot',
  progress: 'bg-status-progress-dot',
  done: 'bg-status-done-dot',
}
// As long as `door-left` in index.css.
const LEAVE_MS = 420

const at = ({ x, y }: Spot): CSSProperties => ({
  left: `calc(50% + ${x}rem)`,
  top: `calc(50% + ${y}rem)`,
})

/** A made-up board behind the pages before Home. Its things part when the person comes in, once
 * what is behind them has loaded: until then it `waits`. */
export function DoorBoard({ shown, waits = false }: { shown: boolean; waits?: boolean }) {
  const [gone, setGone] = useState(!shown)
  if (shown && gone) setGone(false)
  const leaving = !shown && !waits
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setGone(true), LEAVE_MS)
    return () => clearTimeout(timer)
  }, [leaving])
  if (gone) return null
  return (
    <div
      aria-hidden="true"
      data-testid="door-board"
      data-waiting={(!shown && waits) || undefined}
      data-leaving={leaving || undefined}
      className="door-board pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {THINGS.map((thing) => {
        const side = thing.x < 0 ? 'door-left' : 'door-right'
        return 'note' in thing ? (
          <p
            key={thing.note}
            style={{ ...at(thing), background: `var(--sticky-${thing.color})` }}
            className={cn(
              'absolute h-28 w-33 rounded-tag p-3 text-ui leading-snug text-(--sticky-foreground) max-md:hidden',
              side,
            )}
          >
            {thing.note}
          </p>
        ) : (
          <p
            key={thing.key}
            style={at(thing)}
            className={cn(
              'surface-resting absolute flex items-center gap-2 rounded-md px-2.5 py-1.5 text-ui whitespace-nowrap max-md:hidden',
              side,
            )}
          >
            <span className="font-mono text-caption text-primary">{thing.key}</span>
            {thing.title}
            <span className={cn('size-2 rounded-full', DOTS[thing.dot])} />
          </p>
        )
      })}
    </div>
  )
}

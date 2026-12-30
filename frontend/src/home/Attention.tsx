import { AlarmClock, BellRing } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, type MouseEvent } from 'react'
import type { MyReminder } from '@/api/reminders'
import { Button } from '@/components/ui/button'
import { boardHref, goTo } from '@/lib/navigation'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useNow } from '@/timers/clock'
import { formatClock } from '@/timers/time'
import { reminderTitle, shownAt, type Shown } from './reminders'
import type { Block } from './useAttention'

/** What the person asked to be reminded of, from every board. */
export function Attention({ block }: { block: Block }) {
  const now = useNow()
  const { fired, today } = shownAt(block.data, now)
  const box = useRef<HTMLDivElement>(null)
  const tallest = useRef({ width: 0, height: 0 })

  // A row that goes leaves its room behind until the person leaves Home.
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    element.style.minHeight = ''
    const { offsetWidth: width, offsetHeight: height } = element
    const was = tallest.current.width === width ? tallest.current.height : 0
    tallest.current = { width, height: Math.max(was, height) }
    element.style.minHeight = `${tallest.current.height}px`
  }, [fired.rows.length, today.rows.length, fired.more, today.more])

  useEffect(() => {
    // The rows lie differently at another width: the old height says nothing there.
    const forget = () => {
      tallest.current = { width: 0, height: 0 }
      if (box.current) box.current.style.minHeight = ''
    }
    window.addEventListener('resize', forget)
    return () => window.removeEventListener('resize', forget)
  }, [])

  const columns = block.fired && block.today
  return (
    <div
      ref={box}
      className={cn(
        'grid shrink-0 content-start gap-6 min-[1600px]:w-100',
        columns && 'lg:max-[1599px]:grid-cols-2',
      )}
    >
      {(block.fired || fired.rows.length > 0) && (
        <Group
          title="Needs attention"
          count={fired.rows.length + fired.more}
          shown={fired}
          more={(n) => `${n} more went off`}
          empty="Nothing left here."
          went
        />
      )}
      {block.today && (
        <Group
          title="Later today"
          count={today.rows.length + today.more}
          shown={today}
          more={(n) => `${n} more today`}
          empty="Nothing else today."
        />
      )}
    </div>
  )
}

type GroupProps = {
  title: string
  count: number
  shown: Shown
  more: (count: number) => string
  empty: string
  /** These went off already. */
  went?: boolean
}

function Group({ title, count, shown, more, empty, went = false }: GroupProps) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <h2 className="flex min-h-8 items-center gap-2 text-title font-semibold">
        {title}
        {count > 0 && (
          <span className="text-muted-foreground text-ui font-normal tabular-nums">{count}</span>
        )}
      </h2>
      <div className="surface-chrome flex flex-col p-1.5">
        {shown.rows.length === 0 && (
          <p className="text-muted-foreground px-2 py-2.5 text-ui">{empty}</p>
        )}
        <ul>
          {shown.rows.map((reminder) => (
            <Row key={`${reminder.board.id}:${reminder.id}`} reminder={reminder} went={went} />
          ))}
        </ul>
        {shown.more > 0 && (
          <p className="text-muted-foreground px-2 py-1.5 text-caption tabular-nums">
            {more(shown.more)}
          </p>
        )}
      </div>
    </section>
  )
}

function Row({ reminder, went }: { reminder: MyReminder; went: boolean }) {
  const { board, id, at } = reminder
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    goTo(board.id, { element: id })
  }
  const Icon = went ? BellRing : AlarmClock
  return (
    <li>
      <Button asChild variant="row" size="row" className="py-1.5">
        <a href={boardHref(board.id, id)} onClick={open}>
          <span
            className="timer-cube flex size-6 shrink-0 items-center justify-center rounded-md"
            data-state={went ? 'fired' : 'running'}
          >
            <Icon className="size-3.5" strokeWidth={2} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-body font-medium">{reminderTitle(reminder)}</span>
            <span className="text-muted-foreground flex text-caption tabular-nums">
              <span className="truncate">{board.name}</span>
              <span className="shrink-0 whitespace-pre">
                {` · ${went ? relativeTime(at) : formatClock(Date.parse(at))}`}
              </span>
            </span>
          </span>
        </a>
      </Button>
    </li>
  )
}

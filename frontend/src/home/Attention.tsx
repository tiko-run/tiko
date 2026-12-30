import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useNow } from '@/timers/clock'
import { AllReminders } from './AllReminders'
import { ReminderRow } from './ReminderRow'
import { shownAt, type Shown } from './reminders'
import type { Block } from './useAttention'
import { useMarkReminders, type MarkReminders } from './useMarkReminders'

/** What the person asked to be reminded of, from every board. */
export function Attention({ block }: { block: Block }) {
  const now = useNow()
  const { fired, today } = shownAt(block.data, now)
  const mark = useMarkReminders()
  const [all, setAll] = useState(false)
  // The list starts with what was asked for.
  const [first, setFirst] = useState<'fired' | 'today'>('fired')
  const showAll = (part: typeof first) => {
    setFirst(part)
    setAll(true)
  }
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
          mark={mark}
          onShowAll={() => showAll('fired')}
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
          mark={mark}
          onShowAll={() => showAll('today')}
        />
      )}
      <AllReminders data={block.data} first={first} open={all} onOpenChange={setAll} mark={mark} />
    </div>
  )
}

type GroupProps = {
  title: string
  count: number
  shown: Shown
  more: (count: number) => string
  empty: string
  mark: MarkReminders
  onShowAll: () => void
  /** These went off already. */
  went?: boolean
}

function Group({ title, count, shown, more, empty, mark, onShowAll, went = false }: GroupProps) {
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
            <ReminderRow
              key={`${reminder.board.id}:${reminder.id}`}
              reminder={reminder}
              went={went}
              mark={mark}
            />
          ))}
        </ul>
        {shown.more > 0 && (
          <div className="text-muted-foreground flex items-center justify-between gap-2 pl-2 text-caption tabular-nums">
            {more(shown.more)}
            <Button size="sm" variant="ghost" onClick={onShowAll}>
              Show all
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}

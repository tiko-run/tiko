import { AlarmClock, BellRing, Check, Eye, X } from 'lucide-react'
import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { formatClock, formatDue, formatLeft } from './time'
import { describeWatch, SNOOZES, type TimerState } from './timer'
import { setTimerPanelOpen, useTimerPanelOpen } from './panel'
import { groupTimers, sameDay } from './groups'
import type { TimerEntry } from './useTimers'
import { Scroller } from '@/components/Scroller'

const ICONS: Record<TimerState, typeof AlarmClock> = {
  running: AlarmClock,
  soon: AlarmClock,
  fired: BellRing,
  done: Check,
  watching: Eye,
}

function when(timer: TimerEntry, now: number) {
  if (timer.watch && timer.state !== 'done') return describeWatch(timer.watch)
  if (timer.state === 'fired') return `Went off at ${formatClock(timer.at!)}`
  if (timer.state === 'done') return 'Done'
  if (timer.at === null) return 'Waiting'
  const at = sameDay(timer.at, now) ? formatClock(timer.at) : formatDue(timer.at, now)
  return `in ${formatLeft(timer.at - now)} · ${at}`
}

type ButtonProps = { timers: TimerEntry[]; now: number }

/** Board button with the count of running timers and of those that went off. */
export function TimerButton({ timers, now }: ButtonProps) {
  const open = useTimerPanelOpen()
  if (timers.length === 0) return null
  const fired = timers.filter((t) => t.state === 'fired').length
  const running = timers.filter((t) => ['running', 'soon', 'watching'].includes(t.state))
  const next = running.find((t) => t.at !== null)
  const title = next
    ? `Next: ${next.note || 'Reminder'} · in ${formatLeft(next.at! - now)}`
    : 'Reminders on this board'
  return (
    <>
      <Button
        variant={open ? 'secondary' : 'ghost'}
        size="sm"
        className="font-normal"
        aria-label={`Reminders: ${running.length} running, ${fired} gone off`}
        aria-pressed={open}
        title={title}
        data-tour="timer-list"
        onClick={() => setTimerPanelOpen(!open)}
      >
        <AlarmClock strokeWidth={1.75} />
        <span className="tabular-nums">{running.length}</span>
        {fired > 0 && (
          <span
            className="timer-cube flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-label font-semibold tabular-nums"
            data-state="fired"
          >
            {fired}
          </span>
        )}
      </Button>
      <span className="bg-border mx-1 h-4 w-px" />
    </>
  )
}

type PanelProps = {
  timers: TimerEntry[]
  now: number
  onOpen: (id: string) => void
  onDone: (id: string) => void
  onSnooze: (id: string, ms: number) => void
}

/** Every timer of the board; stays open while the user jumps between timers. */
export function TimerPanel({ timers, now, onOpen, onDone, onSnooze }: PanelProps) {
  const open = useTimerPanelOpen()

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      // Esc closes a timer's popover first, the panel on the next press.
      if (event.key !== 'Escape' || document.querySelector('[data-radix-popper-content-wrapper]'))
        return
      setTimerPanelOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  if (!open) return null
  const groups = groupTimers(timers, now)
  return (
    <section
      role="dialog"
      aria-label="Reminders"
      className="surface-chrome absolute top-16 right-4 max-sm:top-29 z-10 flex max-h-[calc(100dvh-8rem)] w-80 flex-col"
    >
      <header className="flex items-center gap-2 border-b py-1 pr-1 pl-3">
        <h2 className="flex-1 text-body font-medium">Reminders</h2>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label="Close"
          onClick={() => setTimerPanelOpen(false)}
        >
          <X strokeWidth={1.75} />
        </Button>
      </header>
      <Scroller viewportClassName="flex flex-col gap-2 p-2">
        {groups.length === 0 && (
          <p className="text-muted-foreground px-1 py-2 text-ui">
            No reminders on this board. Pick the Reminder tool (R) and click an element.
          </p>
        )}
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title} className="flex flex-col">
            <h3 className="text-muted-foreground px-1 pb-1 text-caption font-medium">
              {group.title}
            </h3>
            <ul className="flex flex-col">
              {group.timers.map((timer) => {
                const Icon = ICONS[timer.state]
                return (
                  <li key={timer.id} className="hover:bg-accent group/row rounded-md">
                    <Button
                      variant="row"
                      size="row"
                      type="button"
                      className="px-1 py-1.5 hover:bg-transparent"
                      onClick={() => onOpen(timer.id)}
                    >
                      <span
                        className="timer-cube flex size-6 shrink-0 items-center justify-center rounded-md"
                        data-state={timer.state}
                      >
                        <Icon className="size-3.5" strokeWidth={2} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block truncate text-ui',
                            timer.state === 'done' && 'text-muted-foreground',
                          )}
                        >
                          {timer.note || 'Reminder'}
                        </span>
                        <span className="text-muted-foreground block truncate text-caption tabular-nums">
                          {[when(timer, now), timer.holder && `on ${timer.holder}`]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </Button>
                    {timer.state === 'fired' && (
                      <div className="flex gap-1 pb-1.5 pl-9">
                        <Button size="xs" onClick={() => onDone(timer.id)}>
                          Done
                        </Button>
                        {SNOOZES.map(({ label, ms }) => (
                          <Button
                            key={label}
                            size="xs"
                            variant="ghost"
                            onClick={() => onSnooze(timer.id, ms)}
                          >
                            {label}
                          </Button>
                        ))}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </Scroller>
    </section>
  )
}

import { BellRing, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SnoozeButtons } from './SnoozeButtons'

const SHOWN = 3

export type Note = {
  key: string
  title: string
  /** Where it is and why it went off. */
  detail: string
  open: () => void
  done: () => void
  snooze: (at: number) => void
}

type Props = { notes: Note[]; missed?: number; onDismissMissed?: () => void }

/** Notes at the top right for timers that went off, until each is done or snoozed. */
export function TimerNotes({ notes, missed = 0, onDismissMissed }: Props) {
  if (notes.length === 0 && missed === 0) return null
  const more = notes.length - SHOWN
  return (
    <section
      aria-label="Reminders that went off"
      className="absolute top-16 right-4 max-sm:top-29 z-10 flex w-72 flex-col gap-2"
    >
      {missed > 0 && (
        <div className="surface-chrome flex items-center gap-2 py-1 pr-1 pl-3 text-ui">
          <span className="flex-1">
            {missed === 1
              ? 'A reminder went off while the board was closed.'
              : `${missed} reminders went off while the board was closed.`}
          </span>
          <Button size="icon-xs" variant="ghost" aria-label="Dismiss" onClick={onDismissMissed}>
            <X strokeWidth={1.75} />
          </Button>
        </div>
      )}
      {notes.slice(0, SHOWN).map((note) => (
        <div key={note.key} className="surface-chrome flex flex-col gap-1.5 p-2 text-ui">
          <Button
            variant="row"
            size="row"
            type="button"
            className="p-0 hover:bg-transparent"
            onClick={note.open}
          >
            <span
              className="timer-cube flex size-6 shrink-0 items-center justify-center rounded-md"
              data-state="fired"
            >
              <BellRing className="size-3.5" strokeWidth={2} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{note.title}</span>
              <span className="text-muted-foreground block truncate text-caption">
                {note.detail}
              </span>
            </span>
          </Button>
          <div className="flex gap-1 pl-8">
            <Button size="xs" onClick={note.done}>
              Done
            </Button>
            <SnoozeButtons onSnooze={note.snooze} />
          </div>
        </div>
      ))}
      {more > 0 && (
        <p className="text-muted-foreground px-1 text-caption">
          {more === 1 ? 'One more reminder went off.' : `${more} more reminders went off.`}
        </p>
      )}
    </section>
  )
}

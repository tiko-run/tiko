import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { DateInput } from '@/components/DateInput'
import { DayGrid } from '@/components/DayGrid'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { formatDay, parseDay, today } from '@/modules/gantt/timeline'
import { useNow } from './clock'
import { formatDue, formatLeftLong, momentOf, usualMoments } from './time'
import { SNOOZES } from './timer'

const PICK = 'Pick a day and time'

type PickerProps = {
  /** The moment the reminder goes off again. */
  onSnooze: (at: number) => void
}

type ButtonProps = PickerProps & { size?: 'xs' | 'sm'; className?: string }

/** The snoozes of a reminder that went off, the same wherever it shows. */
export function SnoozeButtons({ onSnooze, size = 'xs' }: ButtonProps) {
  return (
    <>
      {SNOOZES.map(({ label, ms }) => (
        <Button
          key={label}
          type="button"
          size={size}
          variant="ghost"
          onClick={() => onSnooze(Date.now() + ms)}
        >
          {label}
        </Button>
      ))}
      <LaterButton size={size} onSnooze={onSnooze} />
    </>
  )
}

/** Puts a reminder off to a moment people usually mean, or to one they pick. */
export function LaterButton({ onSnooze, size = 'xs', className }: ButtonProps) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size={size}
          variant="ghost"
          title="Snooze until a time you pick"
          className={className}
        >
          Later…
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Snooze until"
        collisionPadding={8}
        className="max-h-(--radix-popover-content-available-height) w-72 gap-2 overflow-y-auto p-2"
      >
        <SnoozePicker
          onSnooze={(at) => {
            setOpen(false)
            onSnooze(at)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function SnoozePicker({ onSnooze }: PickerProps) {
  const now = useNow()
  // A second page in the same place: the moments and the calendar together do not fit a laptop.
  const [picking, setPicking] = useState(false)
  if (picking) return <MomentForm onSnooze={onSnooze} onBack={() => setPicking(false)} />
  return (
    <div className="flex flex-col">
      {usualMoments(now).map(({ label, at }) => (
        <Button key={label} type="button" variant="row" size="row" onClick={() => onSnooze(at)}>
          <span className="flex-1">{label}</span>
          <span className="text-muted-foreground text-caption tabular-nums">
            {formatDue(at, now)}
          </span>
        </Button>
      ))}
      <Button type="button" variant="row" size="row" onClick={() => setPicking(true)}>
        <span className="flex-1">{PICK}</span>
        <ChevronRight strokeWidth={1.75} />
      </Button>
    </div>
  )
}

function MomentForm({ onSnooze, onBack }: PickerProps & { onBack: () => void }) {
  const now = useNow()
  const id = useId()
  const [date, setDate] = useState(() => formatDay(today() + 1))
  const [clock, setClock] = useState('10:00')
  const day = date ? parseDay(date) : undefined
  const at = momentOf(date, clock)
  const problem = !date
    ? 'Pick a day.'
    : at === undefined
      ? 'Type the time like 15:00.'
      : at <= now
        ? 'This time has already passed.'
        : undefined

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (at !== undefined && at > Date.now()) onSnooze(at)
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <Button type="button" variant="row" size="row" autoFocus onClick={onBack}>
        <ChevronLeft strokeWidth={1.75} />
        <span className="font-medium">{PICK}</span>
      </Button>
      <div className="flex gap-2">
        <DateInput
          aria-label="Day"
          value={date}
          onChange={setDate}
          className="min-w-0 flex-1 tabular-nums"
        />
        <Input
          aria-label="Time"
          aria-invalid={(date !== '' && at === undefined) || undefined}
          aria-describedby={id}
          value={clock}
          onChange={(event) => setClock(event.target.value)}
          placeholder="15:00"
          autoComplete="off"
          spellCheck={false}
          className="w-18 tabular-nums"
        />
      </div>
      <DayGrid
        at={day}
        chosen={day === undefined ? [] : [day]}
        onPick={(picked) => setDate(formatDay(picked))}
      />
      <p
        id={id}
        role="status"
        className={cn(
          'px-1 text-caption tabular-nums',
          problem ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        {problem ?? `${formatDue(at!, now)} · in ${formatLeftLong(at! - now)}`}
      </p>
      <Button type="submit" size="sm" disabled={problem !== undefined}>
        Snooze
      </Button>
    </form>
  )
}

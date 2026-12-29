import { useId, useRef, useState } from 'react'
import { DateInput } from '@/components/DateInput'
import { DayGrid } from '@/components/DayGrid'
import { Label } from '@/components/ui/label'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { formatDay, parseDay, type Day } from '@/modules/gantt/timeline'

/** Two ISO dates, both ends included; a field being typed in can be empty. */
export type Range = { start: string; end: string }
type End = keyof Range

type Props = {
  value: Range
  onChange: (next: Range) => void
  /** Names of the fields where "start" and "end" say too little. */
  labels?: Range
  /** The calendar opens over the page from a field, where there is no room to keep it. */
  floating?: boolean
}

/** A first and a last day, typed or picked in one calendar. */
export function DayFields({ value, onChange, labels, floating }: Props) {
  const id = useId()
  const fields = useRef<HTMLDivElement>(null)
  // The end the next click in the calendar sets.
  const [side, setSide] = useState<End>('start')
  const [open, setOpen] = useState(false)
  const start = value.start ? parseDay(value.start) : undefined
  const end = value.end ? parseDay(value.end) : undefined

  const pick = (day: Day) => {
    const iso = formatDay(day)
    if (side === 'start') {
      // Past the end, the whole range moves and keeps its length.
      const length = start !== undefined && end !== undefined ? Math.max(end - start, 0) : 0
      const kept = end !== undefined && end < day ? formatDay(day + length) : value.end
      onChange({ start: iso, end: kept })
      setSide('end')
    } else if (value.start && iso < value.start) {
      // A day before the start is a new start: the end is still to come.
      onChange({ start: iso, end: value.end })
    } else {
      onChange({ ...value, end: iso })
      setSide('start')
      setOpen(false)
    }
  }

  const grid = (
    <DayGrid
      at={(side === 'start' ? start : end) ?? start ?? end}
      chosen={[start, end].filter((day) => day !== undefined)}
      span={start !== undefined && end !== undefined && start <= end ? { start, end } : undefined}
      onPick={pick}
      label={`Pick the ${side}`}
    />
  )
  const inputs = (
    <div ref={fields} className="flex w-full gap-2">
      {(['start', 'end'] as const).map((field) => (
        <div key={field} className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor={`${id}-${field}`} className="text-ui capitalize">
            {field}
          </Label>
          <DateInput
            id={`${id}-${field}`}
            aria-label={labels?.[field]}
            value={value[field]}
            onChange={(iso) => onChange({ ...value, [field]: iso })}
            onFocus={() => setSide(field)}
            onClick={() => setOpen(true)}
            // Which end the calendar sets shows on the field, also once the focus is in the grid.
            className={cn('tabular-nums', (!floating || open) && side === field && 'border-ring')}
          />
        </div>
      ))}
    </div>
  )
  if (!floating)
    return (
      <>
        {inputs}
        {grid}
      </>
    )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>{inputs}</PopoverAnchor>
      <PopoverContent
        align="start"
        className="w-60 p-2"
        // The field keeps the focus, so typing goes on with the calendar open.
        onOpenAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => {
          if (fields.current?.contains(event.target as Node)) event.preventDefault()
        }}
      >
        {grid}
      </PopoverContent>
    </Popover>
  )
}

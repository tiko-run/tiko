import { CalendarRange } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { fitsRange, monday } from '@/calendar/grid'
import { ViewMenu } from '@/calendar/ViewMenu'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { CalendarContent } from '@/modules/calendar/schema'
import { formatDay, parseDay, today } from '@/modules/gantt/timeline'
import type { ModuleControlsProps } from '@/modules/types'

type Props = ModuleControlsProps<CalendarContent>

/** The calendar's view and dates in the selection bar, where a Gantt has its own. */
export function CalendarControls({ content, onChange, side }: Props) {
  return (
    <>
      <ViewMenu
        settings={content}
        onView={(view) => view !== content.view && onChange({ ...content, view })}
        side={side}
      />
      <DatesPopover content={content} onChange={onChange} side={side} />
    </>
  )
}

const PRESETS = [2, 4, 6]

/** `weeks` whole weeks from this one. */
function weeksFromNow(weeks: number) {
  const start = monday(today())
  return { start: formatDay(start), end: formatDay(start + weeks * 7 - 1) }
}

function DatesPopover({ content, onChange, side }: Props) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(content.range ?? weeksFromNow(2))
  const valid =
    Boolean(draft.start && draft.end) && fitsRange(parseDay(draft.start), parseDay(draft.end))
  const show = (range: { start: string; end: string }) => {
    onChange({ ...content, view: 'custom', range })
    setOpen(false)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (valid) show(draft)
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(content.range ?? weeksFromNow(2))
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <Button size="sm" variant={open ? 'secondary' : 'ghost'} aria-label="Dates">
          <CalendarRange className="size-4" strokeWidth={1.75} />
          Dates
        </Button>
      </PopoverTrigger>
      <PopoverContent side={side} className="w-64 p-3">
        <form onSubmit={submit} className="flex flex-col gap-2">
          <div role="group" aria-label="From this week" className="flex gap-1">
            {PRESETS.map((weeks) => (
              <Button
                key={weeks}
                type="button"
                size="sm"
                variant="outline"
                className="flex-1"
                onClick={() => show(weeksFromNow(weeks))}
              >
                {weeks} weeks
              </Button>
            ))}
          </div>
          {(['start', 'end'] as const).map((field) => (
            <div key={field} className="flex flex-col gap-1">
              <Label htmlFor={`calendar-${field}`} className="text-[13px] capitalize">
                {field}
              </Label>
              <Input
                id={`calendar-${field}`}
                type="date"
                value={draft[field]}
                onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}
              />
            </div>
          ))}
          {!valid && (
            <p role="alert" className="text-destructive text-[13px]">
              The end must be after the start, at most a year apart.
            </p>
          )}
          <Button type="submit" size="sm" disabled={!valid}>
            Apply
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}

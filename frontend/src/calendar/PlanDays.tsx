import { useState, type FormEvent } from 'react'
import { DayFields } from '@/calendar/DayFields'
import { Button } from '@/components/ui/button'
import { formatDay, parseDay, type Span } from '@/modules/gantt/timeline'

type Props = { days: Span; onPlan: (days: Span) => void }

/** The days of one task as fields: what a drag does, by keyboard. */
export function PlanDays({ days, onPlan }: Props) {
  const now = { start: formatDay(days.start), end: formatDay(days.end) }
  const [draft, setDraft] = useState(now)
  const valid = Boolean(draft.start && draft.end) && draft.start <= draft.end
  const same = draft.start === now.start && draft.end === now.end
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (valid && !same) onPlan({ start: parseDay(draft.start), end: parseDay(draft.end) })
  }
  return (
    <form
      onSubmit={submit}
      aria-label="Days"
      className="mt-2.5 flex flex-col gap-2 border-t pt-2.5"
    >
      <div className="flex gap-2">
        <DayFields value={draft} onChange={setDraft} />
      </div>
      {!valid && (
        <p role="alert" className="text-destructive text-[13px]">
          The end must be after the start.
        </p>
      )}
      <Button type="submit" size="sm" variant="outline" disabled={!valid || same}>
        Set days
      </Button>
    </form>
  )
}

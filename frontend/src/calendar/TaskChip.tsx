import { Undo2, X } from 'lucide-react'
import type { CSSProperties, PointerEvent, ReactNode } from 'react'
import type { Task } from '@/api/tasks'
import type { CalendarEdit, Press } from '@/calendar/edit'
import { trackerDays } from '@/calendar/grid'
import { PlanDays } from '@/calendar/PlanDays'
import type { Plan } from '@/calendar/settings'
import { CardDetails, miniCardWidth } from '@/canvas/nodes/CardDetails'
import { taskRef } from '@/canvas/tasks-context'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { formatSpan } from '@/modules/gantt/timeline'

/** What every list and grid of the calendar passes to its tasks. */
export type Chips = {
  /** The chip whose mini-card is open. */
  open: string | null
  onOpen: (chip: string | null) => void
  plan: Plan
  edit?: CalendarEdit
  press: (event: PointerEvent, press: Press) => void
  wasDrag: () => boolean
  /** Every task is the person's own: whose it is says nothing. */
  mine?: boolean
  /** More under the mini-card of a task. */
  below?: (task: Task) => ReactNode
}

type Props = {
  chips: Chips
  /** Tells apart the same task in two places. */
  id: string
  task: Task
  label: string
  onPointerDown?: (event: PointerEvent) => void
  className: string
  style?: CSSProperties
  children: ReactNode
}

/** A task in the calendar; a click opens the mini-card its card on the board has. */
export function TaskChip({ chips, id, task, label, children, ...button }: Props) {
  const { open, onOpen, plan, edit, wasDrag, mine, below } = chips
  const days = plan[taskRef(task)]
  const shown = days ?? trackerDays(task)
  const unplan = edit?.unplanOf(task)
  const remove = edit?.removeOf(task)
  return (
    <Popover open={open === id} onOpenChange={(next) => onOpen(next ? id : null)}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          onClickCapture={(event) => {
            if (!wasDrag()) return
            event.preventDefault()
            event.stopPropagation()
          }}
          {...button}
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className={cn(miniCardWidth(task.source), 'p-3')}>
        <CardDetails task={task} planned={days && formatSpan(days)} mine={mine} />
        {below?.(task)}
        {edit && shown && (
          <PlanDays
            key={`${shown.start}:${shown.end}`}
            days={shown}
            onPlan={(next) => edit.onPlan(task, next)}
          />
        )}
        {(unplan || remove) && (
          <div className="-mx-1.5 flex justify-between">
            {unplan && (
              <Button variant="ghost" size="sm" onClick={unplan}>
                <Undo2 strokeWidth={1.75} />
                {task.start || task.due ? 'Follow tracker dates' : 'Clear days'}
              </Button>
            )}
            {remove && (
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive ml-auto"
                onClick={remove}
              >
                <X strokeWidth={1.75} />
                Remove
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

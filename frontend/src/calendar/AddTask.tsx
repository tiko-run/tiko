import { Plus } from 'lucide-react'
import type { CalendarEdit } from '@/calendar/edit'
import { dayName } from '@/calendar/grid'
import { keepOpenWhileSuggesting } from '@/canvas/JqlInput'
import { keepOpenWhileAsking } from '@/canvas/prefixQuestion'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatDate, type Day } from '@/modules/gantt/timeline'

type Props = {
  day: Day
  open: boolean
  onOpen: (open: boolean) => void
  edit: CalendarEdit
  /** Words next to the plus, where there is room. */
  label?: string
  className?: string
}

/** Adds tasks that start on a day. */
export function AddTask({ day, open, onOpen, edit, label, className }: Props) {
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size={label ? 'sm' : 'icon-xs'}
          aria-label={`Add a task on ${dayName(day)}`}
          className={className}
        >
          <Plus strokeWidth={1.75} />
          {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-96 gap-2 p-2"
        onEscapeKeyDown={keepOpenWhileSuggesting}
        onInteractOutside={keepOpenWhileAsking}
      >
        <p className="text-muted-foreground px-1 text-xs">Starts {formatDate(day)}</p>
        {edit.addForm(day, () => onOpen(false))}
      </PopoverContent>
    </Popover>
  )
}

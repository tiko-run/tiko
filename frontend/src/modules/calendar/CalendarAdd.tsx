import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { Task } from '@/api/tasks'
import { keepOpenWhileSuggesting } from '@/canvas/JqlInput'
import { keepOpenWhileAsking } from '@/canvas/prefixQuestion'
import { CardSources } from '@/canvas/Toolbar'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

/** Tasks from a tracker onto the calendar, with the same form as the card tool. */
export function CalendarAdd({ onTasks }: { onTasks: (tasks: Task[]) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="sm" variant={open ? 'secondary' : 'ghost'}>
          <Plus className="size-3.5" />
          Add
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-96 p-2"
        onEscapeKeyDown={keepOpenWhileSuggesting}
        onInteractOutside={keepOpenWhileAsking}
      >
        <CardSources onAdd={onTasks} onDone={() => setOpen(false)} listBelow />
      </PopoverContent>
    </Popover>
  )
}

import type { CSSProperties, ReactNode } from 'react'
import type { Task } from '@/api/tasks'
import { CardDetails } from '@/canvas/nodes/CardDetails'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

type Props = {
  task: Task
  label: string
  open: boolean
  onOpen: (open: boolean) => void
  onRemove?: () => void
  className: string
  style?: CSSProperties
  children: ReactNode
}

/** A task in the calendar; a click opens the mini-card its card on the board has. */
export function TaskChip({
  task,
  label,
  open,
  onOpen,
  onRemove,
  className,
  style,
  children,
}: Props) {
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} title={label} className={className} style={style}>
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-3">
        <CardDetails task={task} onRemove={onRemove} />
      </PopoverContent>
    </Popover>
  )
}

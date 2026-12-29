import type { Task } from '@/api/tasks'
import { Button } from '@/components/ui/button'
import type { CalendarEdit } from '@/calendar/edit'
import { keepOpenWhileSuggesting } from '@/canvas/JqlInput'
import { keepOpenWhileAsking } from '@/canvas/prefixQuestion'
import { taskRef } from '@/canvas/tasks-context'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { formatDate, type Day } from '@/modules/gantt/timeline'
import { shortKey } from '@/sources/registry'
import { BoardSourceMark } from '@/sources/SourceMark'

/** A day tasks are being added on, and what the form hangs from. */
export type Adding = { day: Day; at: HTMLElement }

type Props = {
  adding: Adding
  edit: CalendarEdit
  /** Tasks of the board without any dates: a click gives one this day. */
  undated: Task[]
  onClose: () => void
}

/** Puts tasks on a day: new ones from a tracker, or those the board has without dates. */
export function AddTask({ adding: { day, at }, edit, undated, onClose }: Props) {
  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={{ current: at }} />
      <PopoverContent
        align="start"
        className="w-96 gap-2 p-2"
        onEscapeKeyDown={keepOpenWhileSuggesting}
        onInteractOutside={keepOpenWhileAsking}
      >
        <p className="text-muted-foreground px-1 text-xs">Starts {formatDate(day)}</p>
        {edit.addForm(day, onClose)}
        {undated.length > 0 && (
          <section aria-label="On the board without dates" className="border-t pt-2">
            <h4 className="text-muted-foreground px-1 pb-1 text-xs">On the board without dates</h4>
            <ul className="max-h-48 overflow-y-auto">
              {undated.map((task) => (
                <li key={taskRef(task)}>
                  <Button
                    variant="row"
                    size="row"
                    type="button"
                    aria-label={`${shortKey(task.source, task.key, task.type_name)} ${task.summary}`}
                    className="px-1"
                    onClick={() => {
                      edit.onPlan(task, { start: day, end: day })
                      onClose()
                    }}
                  >
                    <BoardSourceMark source={task.source} />
                    <span className="text-primary font-mono text-xs">
                      {shortKey(task.source, task.key, task.type_name)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{task.summary}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </PopoverContent>
    </Popover>
  )
}

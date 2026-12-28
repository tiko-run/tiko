import { useContext } from 'react'
import { toast } from 'sonner'
import type { Task } from '@/api/tasks'
import { Calendar } from '@/calendar/Calendar'
import { ReadOnlyContext } from '@/canvas/readonly'
import { BoardTasksContext, taskRef } from '@/canvas/tasks-context'
import { addTo, placeOf } from '@/modules/calendar/add'
import { CalendarAdd } from '@/modules/calendar/CalendarAdd'
import { setPlace, usePlace } from '@/modules/calendar/place'
import { MAX_TASKS, type CalendarContent } from '@/modules/calendar/schema'
import type { ModuleViewProps } from '@/modules/types'

/** The calendar as a block of the board: its settings are everyone's, the open day is not. */
export function CalendarModule({
  id,
  content,
  width,
  height,
  onChange,
  host,
}: ModuleViewProps<CalendarContent>) {
  const tasks = useContext(BoardTasksContext)
  const readOnly = useContext(ReadOnlyContext)
  const { settings, ...place } = usePlace(id)

  const add = (list: Task[]) => {
    const next = addTo(content, tasks, list)
    if (next.added.length === 0) {
      const full = content.tasks.length >= MAX_TASKS
      toast(full ? `A calendar holds up to ${MAX_TASKS} tasks` : 'Already on the calendar')
      return
    }
    host.addTasks(next.added)
    onChange(next.content)
    setPlace(id, placeOf(next.added))
  }
  const removeOf = (task: Task) => {
    const rest = content.tasks.filter((own) => taskRef(own) !== taskRef(task))
    if (readOnly || rest.length === content.tasks.length) return undefined
    return () => onChange({ ...content, tasks: rest })
  }

  return (
    <Calendar
      tasks={tasks}
      settings={(readOnly && settings) || content}
      onSettings={(next) =>
        readOnly ? setPlace(id, { settings: next }) : onChange({ ...content, ...next })
      }
      place={place}
      onPlace={(next) => setPlace(id, next)}
      width={width}
      height={height}
      add={!readOnly && <CalendarAdd onTasks={add} />}
      removeOf={removeOf}
    />
  )
}

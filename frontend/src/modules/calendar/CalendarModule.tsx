import { useContext, useMemo } from 'react'
import { toast } from 'sonner'
import { Calendar } from '@/calendar/Calendar'
import type { CalendarEdit } from '@/calendar/edit'
import type { Plan } from '@/calendar/settings'
import { ReadOnlyContext } from '@/canvas/readonly'
import { BoardTasksContext, taskRef } from '@/canvas/tasks-context'
import { CardSources } from '@/canvas/Toolbar'
import { addOn, planned, unplanned } from '@/modules/calendar/add'
import { setPlace, usePlace } from '@/modules/calendar/place'
import { MAX_TASKS, type CalendarContent } from '@/modules/calendar/schema'
import { parseDay } from '@/modules/gantt/timeline'
import type { ModuleViewProps } from '@/modules/types'

const planOf = (content: CalendarContent): Plan =>
  Object.fromEntries(
    Object.entries(content.plan).map(([ref, { start, end }]) => [
      ref,
      { start: parseDay(start), end: parseDay(end) },
    ]),
  )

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
  const plan = useMemo(() => planOf(content), [content])

  const save = (next: CalendarContent | null) => {
    if (next) onChange(next)
    else toast.error(`A calendar holds up to ${MAX_TASKS} tasks`)
    return next !== null
  }
  const edit: CalendarEdit = {
    addForm: (day, done) => (
      <CardSources
        onAdd={(list) => {
          if (save(addOn(content, tasks, list, day))) host.addTasks(list)
        }}
        onDone={done}
        listBelow
      />
    ),
    onPlan: (task, days) => save(planned(content, task, days)),
    unplanOf: (task) =>
      taskRef(task) in content.plan ? () => onChange(unplanned(content, task)) : undefined,
    removeOf: (task) => {
      const rest = content.tasks.filter((own) => taskRef(own) !== taskRef(task))
      if (rest.length === content.tasks.length) return undefined
      return () => onChange({ ...unplanned(content, task), tasks: rest })
    },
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
      plan={plan}
      edit={readOnly ? undefined : edit}
      ownViews={readOnly}
    />
  )
}

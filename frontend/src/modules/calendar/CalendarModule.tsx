import { useContext, useMemo } from 'react'
import { toast } from 'sonner'
import { Calendar } from '@/calendar/Calendar'
import type { CalendarEdit } from '@/calendar/edit'
import type { Plan } from '@/calendar/settings'
import { ReadOnlyContext } from '@/canvas/readonly'
import { BoardTasksContext, TasksContext, taskRef } from '@/canvas/tasks-context'
import { CardSources } from '@/canvas/Toolbar'
import { addOn, planned, unplanned } from '@/modules/calendar/add'
import { refusal } from '@/modules/calendar/limits'
import { usePlace } from '@/modules/calendar/place'
import type { CalendarContent } from '@/modules/calendar/schema'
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
  const board = useContext(BoardTasksContext)
  const known = useContext(TasksContext)
  const tasks = useMemo(
    () => [...new Set([...board, ...content.tasks.flatMap((own) => known[taskRef(own)] ?? [])])],
    [board, known, content.tasks],
  )
  const readOnly = useContext(ReadOnlyContext)
  const [{ settings, ...place }, setPlace] = usePlace(id)
  const plan = useMemo(() => planOf(content), [content])

  const save = (next: CalendarContent | null) => {
    const reason = refusal(content, next)
    if (reason) toast.error(reason)
    else if (next) onChange(next)
    return !reason
  }
  const edit: CalendarEdit = {
    addForm: (day, done) => {
      let added = true
      return (
        <CardSources
          onAdd={(list) => {
            added = save(addOn(content, board, list, day))
            if (added) host.addTasks(list)
          }}
          // What did not fit stays in the field.
          onDone={() => added && done()}
          listBelow
        />
      )
    },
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
        readOnly ? setPlace({ settings: next }) : save({ ...content, ...next })
      }
      place={place}
      onPlace={setPlace}
      width={width}
      height={height}
      plan={plan}
      edit={readOnly ? undefined : edit}
      ownViews={readOnly}
    />
  )
}

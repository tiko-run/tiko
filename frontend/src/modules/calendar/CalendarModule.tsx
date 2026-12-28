import { useContext } from 'react'
import { Calendar } from '@/calendar/Calendar'
import type { CalendarSettings } from '@/calendar/settings'
import { ReadOnlyContext } from '@/canvas/readonly'
import { BoardTasksContext } from '@/canvas/tasks-context'
import { setPlace, usePlace } from '@/modules/calendar/place'
import type { ModuleViewProps } from '@/modules/types'

/** The calendar as a block of the board: its settings are everyone's, the open day is not. */
export function CalendarModule({
  id,
  content,
  width,
  height,
  onChange,
}: ModuleViewProps<CalendarSettings>) {
  const tasks = useContext(BoardTasksContext)
  const readOnly = useContext(ReadOnlyContext)
  const { settings, ...place } = usePlace(id)
  return (
    <Calendar
      tasks={tasks}
      settings={(readOnly && settings) || content}
      onSettings={(next) => (readOnly ? setPlace(id, { settings: next }) : onChange(next))}
      place={place}
      onPlace={(next) => setPlace(id, next)}
      width={width}
      height={height}
    />
  )
}

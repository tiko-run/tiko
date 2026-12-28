import { CalendarDays } from 'lucide-react'
import { DEFAULT_SETTINGS } from '@/calendar/settings'
import { CalendarModule } from '@/modules/calendar/CalendarModule'
import { calendarSchema } from '@/modules/calendar/schema'
import { defineModule } from '@/modules/types'

export const calendar = defineModule({
  kind: 'calendar',
  name: 'Calendar',
  description: 'See when the tasks of this board are due.',
  Icon: CalendarDays,
  size: { width: 960, height: 680 },
  minSize: { width: 480, height: 400 },
  expandable: true,
  viewerUse: true,
  boardTasks: true,
  defaults: () => DEFAULT_SETTINGS,
  schema: calendarSchema,
  // It draws the tasks of the board's cards and Gantts and holds none of its own.
  keys: () => [],
  View: CalendarModule,
})

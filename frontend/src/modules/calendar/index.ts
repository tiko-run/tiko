import { CalendarDays } from 'lucide-react'
import { DEFAULT_SETTINGS } from '@/calendar/settings'
import { CalendarControls } from '@/modules/calendar/CalendarControls'
import { CalendarModule } from '@/modules/calendar/CalendarModule'
import { calendarSchema } from '@/modules/calendar/schema'
import { defineModule } from '@/modules/types'

export const calendar = defineModule({
  kind: 'calendar',
  name: 'Calendar',
  description: 'Plan tasks by day, week or month.',
  Icon: CalendarDays,
  size: { width: 960, height: 680 },
  minSize: { width: 480, height: 400 },
  expandable: true,
  viewerUse: true,
  boardTasks: true,
  defaults: () => ({ ...DEFAULT_SETTINGS, tasks: [], plan: {} }),
  schema: calendarSchema,
  keys: (content) => content.tasks,
  View: CalendarModule,
  Controls: CalendarControls,
})

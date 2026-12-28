import type { Day, Span } from '@/modules/gantt/timeline'

export type View = 'day' | 'week' | 'month'

/** What is kept with a calendar. */
export type CalendarSettings = {
  view: View
  dueOnly: boolean
  hideDone: boolean
  off: string[]
}

/** Days set on the calendar, by task ref; a task without them sits on its tracker's dates. */
export type Plan = Record<string, Span>

/** Where the person is in it now; never saved. */
export type Place = {
  /** The open day; absent follows today. */
  day?: Day
  /** One day opened from the grid, over the kept view. */
  peek?: boolean
  /** The list of tasks without dates is open. */
  undated?: boolean
}

export const DEFAULT_SETTINGS: CalendarSettings = {
  view: 'month',
  dueOnly: false,
  hideDone: false,
  off: [],
}

import type { Day } from '@/modules/gantt/timeline'

export type View = 'day' | 'week' | 'month'

/** What is kept with a calendar. */
export type CalendarSettings = {
  view: View
  dueOnly: boolean
  hideDone: boolean
  off: string[]
}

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

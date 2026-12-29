import type { Day, Span } from '@/modules/gantt/timeline'

export type View = 'day' | 'week' | 'month' | 'quarter' | 'half' | 'year' | 'custom'

/** What is kept with a calendar. */
export type CalendarSettings = {
  view: View
  /** Days of the custom view, as ISO dates. */
  range?: { start: string; end: string }
  dueOnly: boolean
  hideDone: boolean
  off: string[]
}

/** Days set on the calendar, by task ref; a task without them sits on its tracker's dates. */
export type Plan = Record<string, Span>

/** Where the person is in it now; never saved. */
export type Place = {
  /** The open day; absent follows today, or opens the custom view on its own days. */
  day?: Day
  /** The custom days `day` was picked in; with others set since, it says nothing. */
  within?: string
  /** A day or a month opened from the grid, over the kept view, until that one changes. */
  peek?: { view: 'day' | 'month'; over: View }
}

export const DEFAULT_SETTINGS: CalendarSettings = {
  view: 'month',
  dueOnly: false,
  hideDone: false,
  off: [],
}

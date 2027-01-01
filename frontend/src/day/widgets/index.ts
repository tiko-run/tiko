import { defineWidget, type WidgetDef } from '../widget'
import { DayCalendar, readCalendar } from './DayCalendar'
import { NeedsAttention } from './NeedsAttention'
import { Numbers } from './Numbers'

const none = () => ({})

const numbers = defineWidget({ id: 'numbers', title: 'Numbers', read: none, Component: Numbers })
const attention = defineWidget({
  id: 'attention',
  title: 'Needs attention',
  read: none,
  Component: NeedsAttention,
})
const calendar = defineWidget({
  id: 'calendar',
  title: 'Calendar',
  read: readCalendar,
  Component: DayCalendar,
})

/** Where each stands: one layout for everybody, until people can change it. */
export const LAYOUT: Record<'header' | 'side' | 'main', WidgetDef> = {
  header: numbers,
  side: attention,
  main: calendar,
}

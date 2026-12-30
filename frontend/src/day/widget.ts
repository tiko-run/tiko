import type { ComponentType } from 'react'

export type WidgetProps<Settings> = {
  settings: Settings
  /** Fields left out stay as they are. */
  onSettings: (next: Partial<Settings>) => void
  /** Of its cell, in pixels; 0 in the header. */
  width: number
  height: number
}

/** One block of My day; specs/071-calendar/contracts/my-day.md says what it has to answer. */
export type WidgetDef = {
  /** Its name in the kept settings; never reused for something else. */
  id: string
  title: string
  /** What is kept, made whole: anything unreadable gives the defaults. */
  read: (kept: Record<string, unknown>) => unknown
  Component: ComponentType<WidgetProps<never>>
}

export function defineWidget<Settings>(def: {
  id: string
  title: string
  read: (kept: Record<string, unknown>) => Settings
  Component: ComponentType<WidgetProps<Settings>>
}): WidgetDef {
  return def as unknown as WidgetDef
}

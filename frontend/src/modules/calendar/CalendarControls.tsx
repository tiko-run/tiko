import { DatesPopover } from '@/calendar/DatesPopover'
import { ViewMenu } from '@/calendar/ViewMenu'
import type { CalendarContent } from '@/modules/calendar/schema'
import type { ModuleControlsProps } from '@/modules/types'

type Props = ModuleControlsProps<CalendarContent>

/** The calendar's view and dates in the selection bar, where a Gantt has its own. */
export function CalendarControls({ content, onChange, side }: Props) {
  return (
    <>
      <ViewMenu
        settings={content}
        onView={(view) => view !== content.view && onChange({ ...content, view })}
        side={side}
      />
      <DatesPopover
        settings={content}
        onRange={(range) => onChange({ ...content, view: 'custom', range })}
        side={side}
      />
    </>
  )
}

import { ChevronDown } from 'lucide-react'
import type { CalendarSettings, View } from '@/calendar/settings'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

const VIEWS: { view: View; label: string }[] = [
  { view: 'day', label: 'Day' },
  { view: 'week', label: 'Week' },
  { view: 'month', label: 'Month' },
  { view: 'quarter', label: 'Quarter' },
  { view: 'half', label: 'Half-year' },
  { view: 'year', label: 'Year' },
  { view: 'custom', label: 'Own dates' },
]

type Props = {
  settings: CalendarSettings
  onView: (view: View) => void
  side?: 'top' | 'bottom'
}

/** How much time the calendar shows. */
export function ViewMenu({ settings: { view, range }, onView, side }: Props) {
  const label = VIEWS.find((v) => v.view === view)!.label
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* One width for every view, so what stands next to it never moves. */}
        <Button
          size="sm"
          variant="ghost"
          aria-label={`View: ${label}`}
          className="w-26 justify-between"
        >
          {label}
          <ChevronDown className="size-3.5" strokeWidth={1.75} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="start">
        <DropdownMenuRadioGroup value={view} onValueChange={(next) => onView(next as View)}>
          {VIEWS.filter((v) => v.view !== 'custom' || range).map(({ view: value, label: text }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {text}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

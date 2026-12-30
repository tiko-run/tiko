import { ListFilter } from 'lucide-react'
import { useId } from 'react'
import { shownCount, switchProject, switchTracker, type Tracker } from '@/calendar/groups'
import type { CalendarSettings } from '@/calendar/settings'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import { sourceLabel } from '@/sources/registry'
import { SourceMark } from '@/sources/SourceMark'

type Props = {
  trackers: Tracker[]
  /** Tasks with no day to be shown on. */
  undated: number
  settings: CalendarSettings
  onSettings: (next: CalendarSettings) => void
  /** The person's own open tasks: not of a board, and none of them done. */
  mine?: boolean
  /** An icon and the count alone, where the bar is narrow. */
  short?: boolean
}

/** Which trackers and projects the calendar shows. */
export function ProjectFilter(props: Props) {
  const { trackers, undated, settings, onSettings, mine = false, short = false } = props
  const { off, hideDone, dueOnly } = settings
  const { shown, all } = shownCount(trackers, off)
  const id = useId()
  const setOff = (next: string[]) => onSettings({ ...settings, off: next })
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            'tabular-nums',
            short ? 'w-16' : 'w-28',
            (shown < all || (hideDone && !mine) || dueOnly) && 'text-primary',
          )}
        >
          {short ? <ListFilter strokeWidth={1.75} aria-label="Projects" /> : 'Projects'} {shown}/
          {all}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-96 w-72 gap-0 overflow-y-auto p-3 text-ui">
        {trackers.length === 0 && (
          <p className="text-muted-foreground pb-2">
            {mine ? 'No tasks yet.' : 'There are no tasks on this board yet.'}
          </p>
        )}
        {trackers.map((tracker) => {
          const whole = off.includes(tracker.source)
          const some = !whole && tracker.projects.some((p) => off.includes(p.id))
          const none = whole || (some && tracker.projects.every((p) => off.includes(p.id)))
          return (
            <div key={tracker.source} className="pb-1">
              <Row
                id={`${id}-${tracker.source}`}
                checked={none ? false : some ? 'indeterminate' : true}
                onChange={(on) => setOff(switchTracker(tracker, off, on))}
                count={tracker.count}
              >
                <SourceMark source={tracker.source} />
                <span className="truncate font-medium">{sourceLabel(tracker.source)}</span>
              </Row>
              {tracker.projects.map((project) => (
                <Row
                  key={project.id}
                  id={`${id}-${project.id}`}
                  nested
                  checked={!whole && !off.includes(project.id)}
                  onChange={(on) => setOff(switchProject(tracker, project.id, off, on))}
                  count={project.count}
                >
                  <span className="truncate" title={project.name}>
                    {project.name}
                  </span>
                </Row>
              ))}
            </div>
          )
        })}
        <Separator className="my-1" />
        {!mine && (
          <Row
            id={`${id}-done`}
            checked={!hideDone}
            onChange={(on) => onSettings({ ...settings, hideDone: !on })}
          >
            Done tasks
          </Row>
        )}
        <Row
          id={`${id}-due`}
          checked={dueOnly}
          onChange={(on) => onSettings({ ...settings, dueOnly: on })}
        >
          Only on the due day
        </Row>
        {undated > 0 && (
          <p className="text-muted-foreground pt-1 text-xs">
            {undated === 1 ? '1 task has' : `${undated} tasks have`} no dates and{' '}
            {undated === 1 ? 'is' : 'are'} not shown.
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

type RowProps = {
  id: string
  checked: boolean | 'indeterminate'
  onChange: (on: boolean) => void
  count?: number
  nested?: boolean
  children: React.ReactNode
}

function Row({ id, checked, onChange, count, nested, children }: RowProps) {
  return (
    <div className={cn('flex h-7 items-center gap-2', nested && 'pl-6')}>
      <Checkbox id={id} checked={checked} onCheckedChange={(on) => onChange(on === true)} />
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5">
        {children}
      </label>
      {count !== undefined && (
        <span className="text-muted-foreground text-xs tabular-nums">{count}</span>
      )}
    </div>
  )
}

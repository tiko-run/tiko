import { ExternalLink } from 'lucide-react'
import { useContext } from 'react'
import type { Task } from '@/api/tasks'
import { TaskEditor } from '@/canvas/nodes/TaskEditor'
import { GuestContext } from '@/canvas/readonly'
import { Button } from '@/components/ui/button'
import { relativeTime } from '@/lib/time'
import { cn } from '@/lib/utils'
import { StatusLozenge, TypeIcon } from '@/canvas/nodes/TaskBits'
import { isOpaqueKey, isWritable, shortKey, sourceName } from '@/sources/registry'
import { SourceMark } from '@/sources/SourceMark'
import { useTaskLinkProps } from '@/lib/task-links'
import { formatDate, parseDay } from '@/modules/gantt/timeline'

type Props = {
  task: Task
  /** Days it has on the calendar, when they were set there. */
  planned?: string
  /** Shown among the person's own tasks only, so whose it is says nothing. */
  mine?: boolean
}

/** How wide the mini-card of a tracker's tasks is: one with fields to change needs the room. */
export const miniCardWidth = (source: string) => (isWritable(source) ? 'w-88' : 'w-80')

/** White on the label's own color while it reads (WCAG AA, 4.5:1), black otherwise. */
function textOn(hex: string) {
  const [r, g, b] = [0, 2, 4].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
  // Contrast with white is 1.05 / (L + 0.05). Past AA black always has the higher contrast.
  return 1.05 / (luminance + 0.05) >= 4.5 ? '#fff' : '#000'
}

function LabelChip({ name, color }: { name: string; color: string }) {
  return (
    <li
      className={cn(
        'max-w-full truncate rounded-full border border-black/10 px-1.5 text-label leading-4 font-medium dark:border-white/15',
        !color && 'bg-muted text-muted-foreground',
      )}
      style={color ? { backgroundColor: `#${color}`, color: textOn(color) } : undefined}
      // A long label is cut to the mini-card's width; the full name is on hover.
      title={name}
    >
      {name}
    </li>
  )
}

/** "Mon Nov 30", with the year when it is not this one. */
function trackerDate(iso: string) {
  const day = parseDay(iso)
  return formatDate(day, Number(iso.slice(0, 4)) !== new Date().getFullYear())
}

/** Mini-card: who has the task, when it last moved, what its tracker adds, and a way there. */
export function CardDetails(props: Props) {
  const guest = useContext(GuestContext)
  const { task, planned } = props
  if (!guest && task.state === 'ok' && isWritable(task.source))
    return <TaskEditor task={task} planned={planned} />
  return <TaskFacts {...props} />
}

function TaskFacts({ task, planned, mine = false }: Props) {
  const linkProps = useTaskLinkProps()
  const done = task.status_category === 'done'
  const updated = relativeTime(task.updated)
  // Personal tasks have no assignee, and their list stands where other trackers show the key.
  const personal = isOpaqueKey(task.source)
  const rows: [string, string | null][] = [
    ...(mine || (personal && !task.assignee_name)
      ? []
      : [['Assignee', task.assignee_name ?? 'Unassigned'] as [string, string]]),
    // A tracker without priorities gets no empty row.
    ...(task.priority_name ? [['Priority', task.priority_name] as [string, string]] : []),
    ...(planned ? [['Planned', planned] as [string, string]] : []),
    ...(task.start ? [['Start', trackerDate(task.start)] as [string, string]] : []),
    ...(task.due ? [['Due', trackerDate(task.due)] as [string, string]] : []),
    ['Updated', updated],
    ...(task.rows ?? []).map((row): [string, string] => [row.label, row.value]),
  ]
  const labels = task.labels ?? []

  return (
    <div className="flex flex-col gap-2.5 text-ui leading-5">
      <div className="flex items-center gap-1.5">
        <span className="text-muted-foreground">
          <TypeIcon typeName={task.type_name} />
        </span>
        <span className={cn('text-primary font-mono text-xs tabular-nums', done && 'line-through')}>
          {personal ? shortKey(task.source, task.key, task) : task.key}
        </span>
        <StatusLozenge task={task} />
      </div>
      <p className={cn('text-sm leading-[1.35]', done && 'text-muted-foreground')}>
        {task.summary}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd
              className={cn(!value && 'text-muted-foreground')}
              title={label === 'Updated' && task.updated ? task.updated : undefined}
            >
              {value ?? '—'}
            </dd>
          </div>
        ))}
      </dl>
      {labels.length > 0 && (
        <ul aria-label="Labels" className="flex flex-wrap gap-1">
          {labels.map((label) => (
            <LabelChip key={label.name} {...label} />
          ))}
        </ul>
      )}
      {/* Some trackers give no page for a task, as most CalDAV servers do. */}
      {task.url && (
        <Button variant="outline" size="sm" className="self-start" asChild>
          <a
            href={task.url}
            {...linkProps}
            aria-label={`Open in ${sourceName(task.source)}`}
            title={`Open in ${sourceName(task.source)}`}
          >
            <SourceMark source={task.source} />
            Open in the tracker
            <ExternalLink strokeWidth={1.75} />
          </a>
        </Button>
      )}
    </div>
  )
}

import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  GripVertical,
  ListPlus,
  OctagonAlert,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useContext, useState, type MouseEvent, type PointerEvent } from 'react'
import type { Task } from '@/api/tasks'
import { Checkbox } from '@/components/ui/checkbox'
import { TypeIcon } from '@/canvas/nodes/TaskBits'
import type { Row } from '@/modules/gantt/rows'
import { INDENT } from '@/modules/gantt/drag'
import { cn } from '@/lib/utils'
import { BoardSourcesContext } from '@/sources/board-sources'
import { credentialName, isOpaqueKey, shortKey, sourceName } from '@/sources/registry'
import { BoardSourceMark } from '@/sources/SourceMark'
import { useTaskLinkProps } from '@/lib/task-links'
import { useReadOnly } from '@/canvas/readonly'
import { flagsText, worst, type Flags } from '@/modules/gantt/flags'

type Props = {
  row: Row
  depth: number
  hasChildren: boolean
  height: number
  task?: Task
  /** Where the task opens in the tracker: a viewer's key is the link, others have the menu. */
  url?: string
  /** A row just added by the user opens with its title in edit mode. */
  fresh?: boolean
  onTitle: (title: string) => void
  onToggle: () => void
  onAddChild: () => void
  /** Opens the row's menu at a point of the screen. */
  onMenu: (at: { x: number; y: number }) => void
  /** A press on the row, which may become a drag; the Gantt tracks the pointer from here. */
  onPress: (event: PointerEvent) => void
  /** A press on the row's blank space: a drag draws a lasso, a click picks the row. */
  onLasso?: (event: PointerEvent) => void
  /** A leaf's done, ticked here or read from the tracker. */
  done?: boolean
  /** Ticks a row tiko owns; undefined for a task row and for viewers. */
  onDone?: (done: boolean) => void
  /** A parent's done leaves over all leaves of its branch. */
  progress?: { done: number; total: number }
  /** Open risks and blockers on the row's stages, or over a parent's branch; Planning on. */
  flags?: Flags
}

/** The row's label: drag it to reorder, or out of the module to put it back on the board. */
export function GanttLabel({
  row,
  depth,
  hasChildren,
  height,
  task,
  url,
  fresh,
  onTitle,
  onToggle,
  onAddChild,
  onMenu,
  onPress,
  onLasso,
  done: leafDone = false,
  onDone,
  progress,
  flags,
}: Props) {
  const readOnly = useReadOnly()
  const linkProps = useTaskLinkProps()
  const { mixed } = useContext(BoardSourcesContext)
  const [editing, setEditing] = useState(Boolean(fresh))

  const down = (event: PointerEvent) => {
    if ((event.target as Element).closest('a, button, input')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    // The row's own background, past its title, in its indent or between its hover buttons, is
    // blank space: a drag there draws a lasso, a click picks the row.
    const blank =
      event.target === event.currentTarget ||
      (event.target as Element).hasAttribute('data-row-actions')
    if (onLasso && blank) onLasso(event)
    else onPress(event)
  }

  const done = task?.status_category === 'done'
  // Rows of one tracker without readable keys are told apart by their titles.
  const name =
    row.key && !isOpaqueKey(task?.source ?? row.source)
      ? row.key
      : task?.summary || (row.key ? 'Task' : row.title || 'row')
  return (
    <div
      onPointerDown={down}
      onContextMenu={(event) => {
        if (readOnly || (event.target as Element).closest('input')) return
        // The board's own menu is about the whole Gantt.
        event.preventDefault()
        event.stopPropagation()
        onMenu({ x: event.clientX, y: event.clientY })
      }}
      // The press captures the pointer, so the double-click lands here and not on the title.
      onDoubleClick={(event) => {
        if (!row.key && !(event.target as Element).closest('a, button, input')) setEditing(true)
      }}
      className="group/label flex items-center gap-1 border-b border-border/60 pr-1 select-none [&>:not(button)]:cursor-grab"
      style={{ height, paddingLeft: 4 + depth * INDENT }}
    >
      {/* The mark takes the grip's place until hover, so the title keeps its room. */}
      {mixed && row.key && (
        <span className="flex shrink-0 group-hover/label:hidden">
          <BoardSourceMark source={task?.source ?? row.source} />
        </span>
      )}
      <GripVertical
        className={cn(
          'text-muted-foreground/60 size-3.5 shrink-0',
          mixed && row.key && 'hidden group-hover/label:block',
        )}
      />
      {hasChildren ? (
        <button
          type="button"
          aria-label={`${row.collapsed ? 'Expand' : 'Collapse'} ${name}`}
          aria-expanded={!row.collapsed}
          onClick={onToggle}
          className="text-muted-foreground hover:text-foreground pointer-events-auto -mx-0.5 shrink-0 rounded-sm"
        >
          {row.collapsed ? (
            <ChevronRight className="size-3.5" />
          ) : (
            <ChevronDown className="size-3.5" />
          )}
        </button>
      ) : (
        <span className="w-2.5 shrink-0" />
      )}
      {!hasChildren && (
        <Checkbox
          checked={leafDone}
          disabled={!onDone}
          onCheckedChange={(checked) => onDone?.(checked === true)}
          aria-label={`${leafDone ? 'Mark not done' : 'Mark done'}: ${name}`}
          title={
            row.key
              ? `${leafDone ? 'Done' : 'Open'} in ${task ? sourceName(task.source) : 'the tracker'}`
              : undefined
          }
          className={cn(
            'data-checked:border-status-done-foreground data-checked:bg-status-done-foreground mr-0.5 size-3.5',
            // A tracker task's box only follows the tracker: dimmed until done, never clickable.
            // A viewer's box of a row tiko owns keeps full strength.
            row.key
              ? 'disabled:cursor-not-allowed disabled:not-data-checked:opacity-40'
              : 'disabled:cursor-default disabled:opacity-100',
          )}
        />
      )}
      {row.key ? (
        <span
          className={cn(
            'flex min-w-0 items-center gap-1',
            done && 'text-muted-foreground',
            hasChildren && 'font-semibold',
          )}
        >
          {task && task.state !== 'private' && <TypeIcon typeName={task.type_name} />}
          {/* A viewer has no hover actions, so the key itself opens the task. */}
          {/* The key gives up the room of the icon and its gap, or a long one runs out of the column. */}
          {readOnly && url ? (
            <a
              href={url}
              {...linkProps}
              className={cn(
                'pointer-events-auto max-w-[calc(100%-1.125rem)] shrink-0 truncate font-medium hover:underline',
                done && 'line-through',
              )}
            >
              {shortKey(task?.source ?? row.source, row.key, task?.type_name)}
            </a>
          ) : (
            <span
              className={cn(
                'max-w-[calc(100%-1.125rem)] shrink-0 truncate font-medium',
                done && 'line-through',
              )}
            >
              {shortKey(task?.source ?? row.source, row.key, task?.type_name)}
            </span>
          )}
          <span className={cn('truncate', done && 'line-through')} title={task?.summary}>
            {task?.state === 'not_found'
              ? 'not found'
              : task?.state === 'no_token'
                ? [
                    task.summary,
                    `connect your ${sourceName(task.source)} ${credentialName(task.source)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : task?.state === 'not_connected'
                  ? [task.summary, `${sourceName(task.source)} is not connected here`]
                      .filter(Boolean)
                      .join(' · ')
                  : task?.summary}
          </span>
        </span>
      ) : editing ? (
        <input
          autoFocus
          defaultValue={row.title}
          maxLength={200}
          aria-label="Row title"
          className="bg-background min-w-0 flex-1 rounded-sm border px-1 outline-none"
          onBlur={(event) => {
            setEditing(false)
            if (event.target.value !== row.title) onTitle(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
            if (event.key === 'Escape') setEditing(false)
          }}
        />
      ) : (
        <span
          className={cn(
            'truncate',
            !row.title && 'text-muted-foreground',
            hasChildren && 'font-semibold',
            leafDone && 'text-muted-foreground line-through',
          )}
        >
          {row.title || 'Untitled'}
        </span>
      )}
      {progress && progress.total > 0 && (
        <span
          title={`${progress.done} of ${progress.total} done`}
          className={cn(
            'text-muted-foreground shrink-0 pl-1 text-caption tabular-nums',
            progress.done === progress.total && 'text-status-done-foreground font-medium',
          )}
        >
          {progress.done}/{progress.total}
        </span>
      )}
      {flags && <FlagMark flags={flags} count={hasChildren} />}
      <span
        data-row-actions
        // Out of sight but in the tab order: hover or keyboard focus shows them.
        className="bg-panel sr-only ml-auto shrink-0 items-center focus-within:not-sr-only focus-within:flex group-hover/label:not-sr-only group-hover/label:flex"
      >
        <RowAction label={`Add a task under ${name}`} Icon={ListPlus} onClick={onAddChild} />
        <RowAction
          label={`More for ${name}`}
          Icon={Ellipsis}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            onMenu({ x: box.left, y: box.bottom })
          }}
        />
      </span>
    </div>
  )
}

function RowAction({
  label,
  Icon,
  onClick,
}: {
  label: string
  Icon: LucideIcon
  onClick: (event: MouseEvent<HTMLButtonElement>) => void
}) {
  return (
    <Button
      variant="quiet"
      size="icon-2xs"
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon className="size-3.5" />
    </Button>
  )
}

/** The worst open flag of a row, with a count on a parent so a folded group still tells. */
function FlagMark({ flags, count }: { flags: Flags; count: boolean }) {
  const kind = worst(flags)
  if (!kind) return null
  const Icon = kind === 'blocker' ? OctagonAlert : TriangleAlert
  const text = flagsText(flags)
  return (
    <span
      role="img"
      aria-label={text}
      title={text}
      data-flag={kind}
      className={cn(
        'flex shrink-0 items-center gap-0.5 pl-1 text-caption font-medium tabular-nums',
        kind === 'blocker' ? 'text-destructive' : 'text-warning',
      )}
    >
      <Icon className="size-3.5" strokeWidth={2} />
      {count && flags.blocker + flags.risk}
    </span>
  )
}

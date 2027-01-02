import { type NodeProps } from '@xyflow/react'
import { Button } from '@/components/ui/button'
import { memo, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { useViewportStart } from '@/canvas/viewport-start'
import { Popover, PopoverAnchor } from '@/components/ui/popover'
import { useArrival } from '@/canvas/arrive'
import { cn } from '@/lib/utils'
import { useTask } from '@/canvas/tasks-context'
import type { TaskCardNode as TaskCardNodeType } from '@/canvas/types'
import { cardLook, clip } from '@/canvas/nodes/card-look'
import { CardDetails } from '@/canvas/nodes/CardDetails'
import { MiniCard } from '@/canvas/nodes/MiniCard'
import { Handles } from '@/canvas/nodes/Handles'
import { Reactions } from '@/canvas/nodes/Reactions'
import { VoteControl } from '@/voting/VoteControl'
import { Overdue, StatusLozenge, TypeIcon } from '@/canvas/nodes/TaskBits'
import { openSettings } from '@/settings/store'
import { credentialName, isLocal, shortKey, sourceName } from '@/sources/registry'
import { BoardSourceMark } from '@/sources/SourceMark'
import { useTaskLinkProps } from '@/lib/task-links'

// A press that moves further than this is a drag, not a click that opens the mini-card.
const CLICK_SLOP = 4

function TaskCardNodeView({ id, data, selected }: NodeProps<TaskCardNodeType>) {
  const task = useTask(data)
  const linkProps = useTaskLinkProps()
  const [open, setOpen] = useState(false)
  const pressedAt = useRef<{ x: number; y: number } | null>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const noToken = task?.state === 'no_token'
  // Its tracker is not connected here, as on a board imported from another tiko.
  const notConnected = task?.state === 'not_connected'
  // On a public board a guest gets the key and its link, nothing else.
  const hidden = task?.state === 'private'
  const missing = task?.state === 'not_found' || noToken || notConnected || hidden
  const done = task?.status_category === 'done'
  const collapsed = Boolean(data.collapsed)

  // The popover is anchored in screen space and would drift away from a panned card.
  useViewportStart(open, () => setOpen(false))

  const onPointerDown = (event: PointerEvent) => {
    pressedAt.current = { x: event.clientX, y: event.clientY }
  }
  const onClick = (event: MouseEvent) => {
    const start = pressedAt.current
    if (!task || missing || !start) return
    // Shift-click extends the selection, and the key link goes straight to the tracker.
    if (event.shiftKey || (event.target as Element).closest('a')) return
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_SLOP) return
    // A second click on the card closes the mini-card it opened.
    setOpen((now) => !now)
  }

  useArrival(id, anchor)

  // One inline flow, like Confluence's issue macro: wrapped lines start at the left edge.
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <div
            ref={anchor}
            onPointerDown={onPointerDown}
            onClick={onClick}
            className={cn('lifts', cardLook(collapsed), selected && 'border-primary')}
          >
            <BoardSourceMark source={task?.source ?? data.source} className="mr-1.5 align-[-2px]" />
            {task && !hidden && (
              <span className="text-muted-foreground mr-1.5 inline-block align-[-2px]">
                <TypeIcon typeName={task.type_name} />
              </span>
            )}
            {collapsed && !hidden ? (
              // Collapsed, the whole card is the click target for the mini-card.
              <span
                className={cn(
                  'text-primary mr-1.5 font-mono text-xs tabular-nums',
                  done && 'line-through',
                )}
              >
                {shortKey(task?.source ?? data.source, data.key, task)}
              </span>
            ) : (
              <a
                href={task?.url || undefined}
                {...linkProps}
                className={cn(
                  'text-primary font-mono text-xs tabular-nums hover:underline',
                  !hidden && 'mr-1.5',
                  done && 'line-through',
                )}
              >
                {shortKey(task?.source ?? data.source, data.key, task)}
              </a>
            )}
            {/* A long first word goes under the key instead of breaking the key at its hyphen. */}
            <wbr />
            {!task && <span className="text-muted-foreground">Loading…</span>}
            {task?.state === 'not_found' && (
              <span className="text-muted-foreground">
                {isLocal(task.source) && task.summary
                  ? `${clip(task.summary)} · not in this workspace`
                  : 'Not found or no access'}
              </span>
            )}
            {(noToken || notConnected) && task.summary && (
              // What was last seen of the task, until its tracker can be asked again.
              <>
                {!collapsed && (
                  <span className="text-muted-foreground mr-1.5">{clip(task.summary)}</span>
                )}
                <span className="mr-1.5 opacity-60">
                  <StatusLozenge task={task} />
                </span>
              </>
            )}
            {notConnected && (
              <Button
                variant="link"
                size="inline"
                type="button"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => openSettings('task-source')}
              >
                {sourceName(task.source)} is not connected here
              </Button>
            )}
            {noToken && (
              <Button
                variant="link"
                size="inline"
                type="button"
                className="text-muted-foreground hover:text-foreground text-left"
                onClick={() => openSettings('tracker')}
              >
                Connect your {sourceName(task.source)} {credentialName(task.source)} to see this
                task
              </Button>
            )}
            {task && !missing && (
              <>
                {!collapsed && (
                  <span className={cn('mr-1.5', done && 'text-muted-foreground')}>
                    {clip(task.summary)}
                  </span>
                )}
                <StatusLozenge task={task} />
                <Overdue task={task} />
              </>
            )}
            <Handles />
          </div>
        </PopoverAnchor>
        {task && !missing && (
          <MiniCard
            source={task.source}
            // A press on the card itself is its own click, which toggles; closing here too
            // would open the mini-card again at once.
            onPointerDownOutside={(event) => {
              if (anchor.current?.contains(event.target as Node)) event.preventDefault()
            }}
          >
            <CardDetails task={task} />
          </MiniCard>
        )}
      </Popover>
      <Reactions id={id} data={data} />
      <VoteControl id={id} />
    </>
  )
}

export const TaskCardNode = memo(TaskCardNodeView)

import { useStoreApi, type NodeProps } from '@xyflow/react'
import { memo, useContext, useMemo, useState, type ComponentType } from 'react'
import type { Task } from '@/api/tasks'
import { useFull } from '@/canvas/detail'
import { fitOf } from '@/canvas/fit'
import { cardLook, clip } from '@/canvas/nodes/card-look'
import { LinkedText } from '@/canvas/nodes/LinkedText'
import { MarkedText } from '@/canvas/nodes/MarkedText'
import { turned } from '@/canvas/nodes/Rotator'
import { Overdue, StatusLozenge, TypeIcon } from '@/canvas/nodes/TaskBits'
import { FarContext } from '@/canvas/readonly'
import { faded, fillCss, textPx } from '@/canvas/selection-props'
import { shapePath, textInset } from '@/canvas/shapes'
import { useTask } from '@/canvas/tasks-context'
import type {
  CodeNode,
  FrameNode,
  ImageNode,
  ModuleNode,
  ShapeNode,
  StickyNode,
  TaskCardNode,
  TextNode,
} from '@/canvas/types'
import { STACK } from '@/canvas/stack'
import { formattedLines } from '@/lib/marks'
import { cn } from '@/lib/utils'
import { shortKey } from '@/sources/registry'
import { BoardSourceMark } from '@/sources/SourceMark'

/**
 * A node type drawn as a block when the board is zoomed far out, like Miro below 20%, and while
 * it is off screen: it has no grips or editor, and far out its text turns into grey bars.
 * Off screen the text stays, for a swipe brings blocks into view before they are full. `anyZoom` keeps a type itself far out, so only off screen it is a block.
 */
export function farView<P extends NodeProps>(
  Full: ComponentType<P>,
  Far: ComponentType<P>,
  { anyZoom = false } = {},
) {
  function FarOrFull(props: P) {
    const far = useContext(FarContext)
    const full = useFull(props.id, anyZoom) ?? (anyZoom || !far)
    return full ? <Full {...props} /> : <Far {...props} />
  }
  FarOrFull.displayName = `FarView(${Full.displayName ?? Full.name})`
  return FarOrFull
}

/** The words as the full element shows them. */
function Words({ data }: { data: { text: string; markdown?: string } }) {
  const lines = useMemo(() => formattedLines(data.text, data.markdown), [data])
  return (
    <div className="max-w-full min-w-0 break-words whitespace-pre-wrap">
      {lines ? <MarkedText lines={lines} /> : <LinkedText text={data.text} />}
    </div>
  )
}

// One bar for every 30 characters or line, at most three: enough to tell a long note from a short one.
function lines(text: string) {
  if (!text.trim()) return 0
  return Math.min(3, Math.max(text.split('\n').length, Math.ceil(text.length / 30)))
}

const WIDTHS = ['100%', '85%', '60%']

function Bars({ count, className }: { count: number; className?: string }) {
  return Array.from({ length: count }, (_, index) => (
    <span
      key={index}
      className={cn('block h-3 shrink-0 rounded-tag bg-current opacity-25', className)}
      style={{ width: count === 1 ? '70%' : WIDTHS[index] }}
    />
  ))
}

export const FarSticky = memo(function FarSticky({
  data,
  selected,
  width = 0,
  height = 0,
}: NodeProps<StickyNode>) {
  const far = useContext(FarContext)
  return (
    <div
      className={cn(
        'relative h-full w-full rounded-md p-3 leading-[1.35]',
        far && 'flex flex-col gap-2.5',
        selected && 'outline-primary outline-1',
        data.stack && STACK,
      )}
      style={{
        background: faded(`var(--sticky-${data.color})`, data.opacity),
        color: faded('var(--sticky-foreground)', data.opacity),
        ['--link' as string]: faded('var(--sticky-link)', data.opacity),
        fontSize: far ? undefined : fitOf(data, width, height),
        fontWeight: data.bold ? 600 : undefined,
        ...turned(data.rotation),
      }}
      data-text-align={data.align}
      data-text-valign={data.valign}
    >
      {far ? (
        <Bars count={lines(data.text)} />
      ) : (
        <div className="sticky-text h-full overflow-hidden">
          <Words data={data} />
        </div>
      )}
    </div>
  )
})

export const FarShape = memo(function FarShape({
  data,
  selected,
  width = 0,
  height = 0,
}: NodeProps<ShapeNode>) {
  const stroke = data.stroke ?? 1.5
  const far = useContext(FarContext)
  return (
    <div
      className={cn('relative h-full w-full', selected && 'outline-primary outline-1')}
      style={{
        ...turned(data.rotation),
        color:
          data.color === 'none' || data.color === 'surface'
            ? undefined
            : 'var(--sticky-foreground)',
      }}
    >
      <div
        className="absolute inset-0"
        style={{ opacity: data.opacity === undefined ? undefined : data.opacity / 100 }}
      >
        <svg aria-hidden className="absolute inset-0 size-full overflow-visible">
          <path
            d={shapePath(data.shape, width, height)}
            fill={fillCss(data.color)}
            stroke="currentColor"
            strokeWidth={stroke}
            strokeDasharray={data.dash ? `${stroke * 4} ${stroke * 3}` : undefined}
            strokeLinejoin="round"
          />
        </svg>
        {data.text.trim() && !far && (
          <div
            className="shape-text"
            data-text-align={data.align}
            data-text-valign={data.valign}
            style={{
              inset: textInset(data.shape),
              fontSize: textPx('shape', data.size, data.font),
              fontWeight: data.bold ? 600 : undefined,
            }}
          >
            <div>
              <Words data={data} />
            </div>
          </div>
        )}
        {data.text.trim() && far && (
          <div
            className="absolute flex items-center justify-center"
            style={{ inset: textInset(data.shape) }}
          >
            <Bars count={1} />
          </div>
        )}
      </div>
    </div>
  )
})

export const FarText = memo(function FarText({ data, selected }: NodeProps<TextNode>) {
  const far = useContext(FarContext)
  return (
    <div
      className={cn(
        'h-full w-full rounded-sm px-1 leading-[1.35]',
        far && 'flex flex-col justify-center gap-2',
        selected && 'outline-primary outline-1',
      )}
      style={{
        ...turned(data.rotation),
        color: faded('var(--foreground)', data.opacity),
        fontSize: textPx('text', data.size, data.font),
        fontWeight: data.bold ? 600 : undefined,
      }}
      data-text-align={data.align}
      data-text-valign={data.valign}
    >
      {far ? <Bars count={lines(data.text)} /> : <Words data={data} />}
    </div>
  )
})

export const FarFrame = memo(function FarFrame({ data, selected }: NodeProps<FrameNode>) {
  const tint =
    data.color && data.color !== 'none'
      ? `color-mix(in oklch, var(--sticky-${data.color}) var(--frame-tint), transparent)`
      : undefined
  const opacity = data.opacity === undefined ? undefined : data.opacity / 100
  return (
    <div
      className={cn('relative h-full w-full rounded-md', selected && 'outline-primary outline-1')}
    >
      <div
        className={cn(
          'absolute inset-0 rounded-md border',
          !tint && 'bg-muted/40',
          selected && !tint && 'bg-accent',
        )}
        style={{ background: tint, opacity }}
      />
      {data.title.trim() && (
        <span
          className="frame-title text-muted-foreground absolute bottom-full left-0 mb-1 block h-3 max-w-full rounded-tag bg-current opacity-40"
          style={{ width: `${Math.min(data.title.length, 40) * 7}px` }}
        />
      )}
    </div>
  )
})

// Off screen only: keeps the place without loading the picture.
export const FarImage = memo(function FarImage({ data }: NodeProps<ImageNode>) {
  return <div className="h-full w-full" style={{ background: data.color }} />
})

export const FarModule = memo(function FarModule({ data, selected }: NodeProps<ModuleNode>) {
  return (
    <div
      className={cn(
        'surface-resting flex h-full w-full flex-col rounded-md',
        selected && 'border-primary',
      )}
    >
      <div className="text-muted-foreground flex h-9 shrink-0 items-center border-b px-3">
        <Bars count={data.title?.trim() ? 1 : 0} className="max-w-40" />
      </div>
      <div className="bg-muted/60 m-2 flex-1 rounded-sm" />
    </div>
  )
})

// The lozenge's ink on the light card, its fill on the dark one: whichever stands out.
const STATUS_BAR = {
  new: 'bg-status-new-foreground dark:bg-status-new',
  indeterminate: 'bg-status-progress-foreground dark:bg-status-progress',
  done: 'bg-status-done-foreground dark:bg-status-done',
}

/** The flow of the full card without its links and menus, so it is as large from the start. */
function CardWords({
  data,
  task,
  selected,
}: {
  data: TaskCardNode['data']
  task: Task
  selected?: boolean
}) {
  const done = task.status_category === 'done'
  return (
    <div className={cn(cardLook(Boolean(data.collapsed)), selected && 'border-primary')}>
      <BoardSourceMark source={task.source ?? data.source} className="mr-1.5 align-[-2px]" />
      <span className="text-muted-foreground mr-1.5 inline-block align-[-2px]">
        <TypeIcon typeName={task.type_name} />
      </span>
      <span
        className={cn('text-primary mr-1.5 font-mono text-xs tabular-nums', done && 'line-through')}
      >
        {shortKey(task.source ?? data.source, data.key, task.type_name)}
      </span>
      <wbr />
      {!data.collapsed && (
        <span className={cn('mr-1.5', done && 'text-muted-foreground')}>{clip(task.summary)}</span>
      )}
      <StatusLozenge task={task} />
      <Overdue task={task} />
    </div>
  )
}

// A card has no size of its own: it keeps the one it was measured at, or a collapsed card's.
export const FarCard = memo(function FarCard({
  data,
  selected,
  width,
  height,
}: NodeProps<TaskCardNode>) {
  const task = useTask(data)
  const far = useContext(FarContext)
  // Any other state has more to say than fits a block, and is rare.
  if (!far && task?.state === 'ok') return <CardWords data={data} task={task} selected={selected} />
  return (
    <div
      className={cn(
        'bg-card text-muted-foreground flex items-center gap-1.5 rounded-md border px-2',
        selected && 'border-primary',
      )}
      style={{ width: width || 160, height: height || 24 }}
    >
      {task && (
        <span
          className={cn('block h-2 w-7 shrink-0 rounded-tag', STATUS_BAR[task.status_category])}
        />
      )}
      <Bars count={1} className="h-2 flex-1" />
    </div>
  )
})

export const FarCode = memo(function FarCode({ id, data, selected }: NodeProps<CodeNode>) {
  const store = useStoreApi()
  // The block keeps the height the full element had, so zooming out does not move arrows.
  const [height] = useState(() => {
    const measured = store.getState().nodeLookup.get(id)?.measured.height
    if (measured) return measured
    return data.collapsed ? 34 : 58 + 20 * Math.max(1, data.text.split('\n').length)
  })
  return (
    <div
      className={cn(
        'bg-card flex w-full flex-col gap-2.5 rounded-md border',
        // A folded block is only its header: body padding would grow it past the full one.
        !data.collapsed && 'p-3 pt-11',
        selected && 'outline-primary outline-1',
      )}
      style={{ height }}
    >
      {!data.collapsed && <Bars count={lines(data.text)} />}
    </div>
  )
})

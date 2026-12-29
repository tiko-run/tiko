import { useReactFlow, useStore, type NodeProps } from '@xyflow/react'
import { Eye, EyeOff } from 'lucide-react'
import { MIN_SIZE } from '@/canvas/min-size'
import { Resizer } from '@/canvas/nodes/Resizer'
import { memo, useContext } from 'react'
import { EditableText } from '@/canvas/nodes/EditableText'
import { Handles } from '@/canvas/nodes/Handles'
import type { FrameNode as FrameNodeType } from '@/canvas/types'
import { cn } from '@/lib/utils'
import { ReadOnlyContext, useReadOnly } from '@/canvas/readonly'
import { Button } from '@/components/ui/button'

/** In place of what a frame hides. A locked frame opens too: only a viewer cannot. */
function HiddenContent({ id }: { id: string }) {
  const viewer = useContext(ReadOnlyContext)
  const { updateNodeData } = useReactFlow()
  const count = useStore(
    (state) =>
      [...(state.parentLookup.get(id)?.values() ?? [])].filter((n) => n.type !== 'anchor').length,
  )
  return (
    <div className="text-muted-foreground absolute inset-0 flex flex-col items-center justify-center gap-2 p-2 text-center text-ui">
      <EyeOff className="size-5" strokeWidth={1.75} />
      {count === 1 ? '1 element hidden' : `${count} elements hidden`}
      {!viewer && (
        <Button
          variant="outline"
          size="sm"
          className="nodrag"
          onClick={() => updateNodeData(id, { hidden: undefined })}
        >
          <Eye strokeWidth={1.75} />
          Show
        </Button>
      )}
    </div>
  )
}

function FrameNodeView({ id, data, selected }: NodeProps<FrameNodeType>) {
  const readOnly = useReadOnly()
  // A tint, not the full color: the elements inside keep their own surfaces readable.
  const tint =
    data.color && data.color !== 'none'
      ? `color-mix(in oklch, var(--sticky-${data.color}) var(--frame-tint), transparent)`
      : undefined
  // Faded below the handles, so a faint frame is still plain to resize.
  const opacity = data.opacity === undefined ? undefined : data.opacity / 100
  // Title sits above the border, like Miro, so it never covers the cards inside.
  return (
    // The selection outline sits outside the faded layer, so a faint frame still shows it is picked.
    <div
      className={cn(
        'relative h-full w-full rounded-surface',
        selected && 'outline-primary outline-1',
      )}
    >
      <div
        className={cn(
          'frame-fill absolute inset-0 rounded-surface border',
          !tint && 'bg-tray border-transparent',
        )}
        style={{ background: tint, opacity }}
      />
      {data.hidden && <HiddenContent id={id} />}
      <Resizer
        isVisible={selected && !readOnly}
        minWidth={MIN_SIZE.frame.width}
        minHeight={MIN_SIZE.frame.height}
      />
      <div
        className="frame-title absolute bottom-full left-0 mb-1 max-w-full text-ui font-medium"
        style={{ opacity }}
      >
        <EditableText
          nodeId={id}
          value={data.title}
          field="title"
          maxLength={200}
          placeholder="Frame"
          singleLine
          className="text-muted-foreground truncate"
        />
      </div>
      <Handles />
    </div>
  )
}

export const FrameNode = memo(FrameNodeView)

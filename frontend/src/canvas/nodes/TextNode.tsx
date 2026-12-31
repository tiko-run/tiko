import { type NodeProps } from '@xyflow/react'
import { MIN_SIZE } from '@/canvas/min-size'
import { Resizer } from '@/canvas/nodes/Resizer'
import { Rotator, turned, useTurnedHandles } from '@/canvas/nodes/Rotator'
import { memo } from 'react'
import { EditableText } from '@/canvas/nodes/EditableText'
import { Handles } from '@/canvas/nodes/Handles'
import { faded, textPx } from '@/canvas/selection-props'
import type { TextNode as TextNodeType } from '@/canvas/types'
import { cn } from '@/lib/utils'
import { useReadOnly } from '@/canvas/readonly'

function TextNodeView({ id, data, selected }: NodeProps<TextNodeType>) {
  const readOnly = useReadOnly()
  useTurnedHandles(id, data.rotation)
  return (
    <div className="relative h-full w-full" style={turned(data.rotation)}>
      <Resizer
        isVisible={selected && !readOnly}
        rotation={data.rotation}
        minWidth={MIN_SIZE.text.width}
        minHeight={MIN_SIZE.text.height}
      />
      <div
        className={cn(
          'h-full w-full rounded-sm px-1 leading-[1.35]',
          selected && 'outline-primary outline-1',
        )}
        data-text-align={data.align}
        data-text-valign={data.valign}
        style={{
          fontSize: textPx('text', data.size, data.font),
          fontWeight: data.bold ? 600 : undefined,
          color: data.opacity === undefined ? undefined : faded('var(--foreground)', data.opacity),
          ['--link' as string]:
            data.opacity === undefined ? undefined : faded('var(--primary)', data.opacity),
        }}
      >
        <EditableText
          nodeId={id}
          value={data.text}
          field="text"
          markdown={data.markdown ?? null}
          maxLength={5000}
          placeholder="Text"
        />
      </div>
      {/* Last, so the element never covers its turning spots. */}
      <Rotator id={id} rotation={data.rotation} isVisible={selected && !readOnly} />
      <Handles />
    </div>
  )
}

export const TextNode = memo(TextNodeView)

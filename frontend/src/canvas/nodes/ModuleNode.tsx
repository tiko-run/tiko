import { useReactFlow, type NodeProps } from '@xyflow/react'
import { Resizer } from '@/canvas/nodes/Resizer'
import { Maximize2, Puzzle } from 'lucide-react'
import { memo, useCallback, useContext, useEffect, type ReactNode } from 'react'
import { MODULE_HEADER as HEADER } from '@/canvas/modules'
import { EditableText } from '@/canvas/nodes/EditableText'
import { Button } from '@/components/ui/button'
import { Handles } from '@/canvas/nodes/Handles'
import type { ModuleNode as ModuleNodeType } from '@/canvas/types'
import { ExpandedIdContext, ExpandModuleContext } from '@/modules/expanded'
import { ModuleHostContext } from '@/modules/host-context'
import { findModule, parseContent } from '@/modules/registry'
import { cn } from '@/lib/utils'
import { LockedContext, ReadOnlyContext, useReadOnly } from '@/canvas/readonly'
import { usePlanning } from '@/planning/context'

function ModuleNodeView({ id, data, selected, width, height }: NodeProps<ModuleNodeType>) {
  // Locked in place, a module keeps its title and size and is still worked in.
  const fixed = useReadOnly()
  const readOnly = useContext(ReadOnlyContext)
  const planning = usePlanning()
  const { updateNodeData, updateNode } = useReactFlow()
  const host = useContext(ModuleHostContext)
  const expand = useContext(ExpandModuleContext)
  const asleep = useContext(ExpandedIdContext) === id
  const def = findModule(data.kind)
  const parsed = def && parseContent(def, data.content)
  const onChange = useCallback(
    (content: unknown) => updateNodeData(id, { content }),
    [id, updateNodeData],
  )

  const content = parsed?.success ? parsed.data : undefined
  const minHeight =
    HEADER + (content !== undefined && def?.minHeight ? def.minHeight(content, planning) : 0)
  const tooShort = height !== undefined && height < minHeight

  // New rows grow the block instead of hiding behind its bottom edge.
  useEffect(() => {
    if (tooShort) updateNode(id, { height: minHeight })
  }, [id, tooShort, minHeight, updateNode])

  const view =
    def && content !== undefined
      ? {
          id,
          content,
          width: width ?? def.size.width,
          height: Math.max((height ?? def.size.height) - HEADER, 0),
          selected: Boolean(selected),
          expanded: false,
          onChange,
          host,
        }
      : null
  const Icon = def?.Icon ?? Puzzle

  return (
    <div
      className={cn(
        'lifts lifts-large surface-resting flex h-full w-full flex-col rounded-md',
        selected && 'border-primary ring-primary ring-1',
        !view && 'border-dashed',
      )}
    >
      <Resizer
        isVisible={selected && !fixed}
        minWidth={def?.minSize.width ?? 160}
        minHeight={Math.max(def?.minSize.height ?? 80, minHeight)}
      />
      <div
        className="flex shrink-0 items-center gap-2 border-b px-3 text-ui font-medium"
        style={{ height: HEADER }}
      >
        <Icon className="text-muted-foreground size-4" strokeWidth={1.75} />
        <EditableText
          nodeId={id}
          value={data.title ?? ''}
          field="title"
          maxLength={200}
          placeholder={def?.name ?? data.kind}
          singleLine
          className="min-w-0 flex-1 truncate"
        />
        {view && def?.expandable && expand && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Expand"
            title="Expand"
            className="nodrag text-muted-foreground -mr-1.5"
            onClick={() => expand(id)}
          >
            <Maximize2 strokeWidth={1.75} />
          </Button>
        )}
      </div>
      {/* A viewer sees the module but cannot click into it to change it. Their own fold may open
          rows the block was not sized for, and they cannot resize it: the block clips them. */}
      <div
        className={cn(
          'nodrag nopan relative min-h-0 flex-1 cursor-default',
          readOnly && 'overflow-hidden',
          readOnly && !def?.viewerUse && 'pointer-events-none',
        )}
      >
        {view && def ? (
          // Asleep it is also left out of style and layout: the open view covers it anyway.
          <div className="h-full" style={asleep ? { contentVisibility: 'hidden' } : undefined}>
            <Asleep asleep={asleep}>
              <LockedContext.Provider value={false}>
                <def.View {...view} />
              </LockedContext.Provider>
            </Asleep>
          </div>
        ) : (
          <p className="text-muted-foreground p-3 text-ui">
            {def
              ? 'This module has content this version cannot read.'
              : `Unknown module "${data.kind}". A newer tiko can show it; it is kept as is.`}
          </p>
        )}
      </div>
      <Handles />
    </div>
  )
}

/** Keeps its last frame while asleep: the board's copy of an expanded module does not draw. */
const Asleep = memo(
  ({ children }: { asleep: boolean; children: ReactNode }) => children,
  (_, next) => next.asleep,
)

export const ModuleNode = memo(ModuleNodeView)

import { AlarmClock, Code, Frame, ImagePlus, StickyNote, TicketPlus, Type } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { ActionItems, useAfterClose, type Action } from '@/canvas/actions'
import type { XYPosition } from '@xyflow/react'
import type { Task } from '@/api/tasks'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { keepOpenWhileSuggesting } from '@/canvas/JqlInput'
import { keepOpenWhileAsking } from '@/canvas/prefixQuestion'
import { useImagePicker } from '@/canvas/ImagePicker'
import { CardSources } from '@/canvas/Toolbar'
import { MODULES } from '@/modules/registry'

export type MenuTarget = { kind: 'pane'; point: XYPosition } | { kind: 'selection' }
export type PlaceTool = 'frame' | 'sticky' | 'text' | 'code' | 'timer'

type Props = {
  target: MenuTarget | null
  onPlace: (tool: PlaceTool, point: XYPosition) => void
  onAddCards: (tasks: Task[], point: XYPosition) => void
  onAddModule: (kind: string, point: XYPosition) => void
  onAddImages: (files: File[], point: XYPosition) => void
  /** What the selection can do. */
  actions: Action[][]
  children: ReactNode
}

const PLACE: { tool: PlaceTool; label: string; Icon: typeof Frame }[] = [
  { tool: 'frame', label: 'Add frame', Icon: Frame },
  { tool: 'sticky', label: 'Add sticky note', Icon: StickyNote },
  { tool: 'text', label: 'Add text', Icon: Type },
  { tool: 'code', label: 'Add code', Icon: Code },
  { tool: 'timer', label: 'Add reminder', Icon: AlarmClock },
]

const KIT = {
  Item: ContextMenuItem,
  Shortcut: ContextMenuShortcut,
  Separator: ContextMenuSeparator,
}

const CANVAS_TARGETS =
  '.react-flow__pane, .react-flow__node, .react-flow__edge, .edge-label-place, .react-flow__nodesselection-rect'

/** Right-click menu: add elements at the clicked spot, or act on the selection. */
export function CanvasContextMenu({
  target,
  onPlace,
  onAddCards,
  onAddModule,
  onAddImages,
  actions,
  children,
}: Props) {
  // Screen point where "Add task card" opens its input; the card lands there too.
  const [cardAt, setCardAt] = useState<XYPosition | null>(null)
  const { later, onCloseAutoFocus } = useAfterClose()
  // Pictures land where the menu was opened.
  const imagesAt = useRef<XYPosition | null>(null)
  const images = useImagePicker((files) => {
    if (imagesAt.current) onAddImages(files, imagesAt.current)
  })

  return (
    <>
      {images.input}
      <ContextMenu>
        <ContextMenuTrigger
          asChild
          onContextMenu={(event) => {
            // Zoom controls and node toolbars set no target; a stale one would act on the old spot.
            if (!(event.target as Element).closest(CANVAS_TARGETS)) event.preventDefault()
          }}
        >
          {children}
        </ContextMenuTrigger>
        <ContextMenuContent className="w-56" onCloseAutoFocus={onCloseAutoFocus}>
          {target?.kind === 'pane' && (
            <>
              <ContextMenuItem onSelect={later(() => setCardAt(target.point))}>
                <TicketPlus strokeWidth={1.75} />
                Add task card
              </ContextMenuItem>
              {PLACE.map(({ tool, label, Icon }) => (
                <ContextMenuItem key={tool} onSelect={later(() => onPlace(tool, target.point))}>
                  <Icon strokeWidth={1.75} />
                  {label}
                </ContextMenuItem>
              ))}
              <ContextMenuItem
                onSelect={() => {
                  // Opened in the click itself: a picker needs the person's gesture.
                  imagesAt.current = target.point
                  images.open()
                }}
              >
                <ImagePlus strokeWidth={1.75} />
                Add image
              </ContextMenuItem>
              {MODULES.map(({ kind, name, Icon }) => (
                <ContextMenuItem key={kind} onSelect={later(() => onAddModule(kind, target.point))}>
                  <Icon strokeWidth={1.75} />
                  Add {name}
                </ContextMenuItem>
              ))}
            </>
          )}
          {target?.kind === 'selection' && <ActionItems groups={actions} kit={KIT} later={later} />}
        </ContextMenuContent>
      </ContextMenu>
      <Popover open={cardAt !== null} onOpenChange={(open) => !open && setCardAt(null)}>
        <PopoverAnchor
          className="fixed size-0"
          style={{ left: cardAt?.x ?? 0, top: cardAt?.y ?? 0 }}
        />
        <PopoverContent
          align="start"
          className="w-96 p-2"
          onEscapeKeyDown={keepOpenWhileSuggesting}
          onInteractOutside={keepOpenWhileAsking}
        >
          <CardSources
            onAdd={(tasks) => cardAt && onAddCards(tasks, cardAt)}
            onDone={() => setCardAt(null)}
          />
        </PopoverContent>
      </Popover>
    </>
  )
}

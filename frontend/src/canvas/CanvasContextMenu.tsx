import { AlarmClock, Code, Frame, ImagePlus, StickyNote, Type } from 'lucide-react'
import { TaskCardIcon } from '@/components/TaskCardIcon'
import { useRef, useState, type ReactNode } from 'react'
import { ActionItems, useAfterClose, type Action } from '@/canvas/actions'
import type { XYPosition } from '@xyflow/react'
import type { Task } from '@/api/tasks'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { keepOpenWhileSuggesting } from '@/canvas/JqlInput'
import { keepOpenWhileAsking } from '@/canvas/prefixQuestion'
import { useImagePicker } from '@/canvas/ImagePicker'
import { CardSources } from '@/canvas/Toolbar'
import { menuKeys, type ShortcutId } from '@/lib/shortcuts'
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

type Placed = { tool: PlaceTool; label: string; Icon: typeof Frame }
const LAYOUT: Placed[] = [
  { tool: 'sticky', label: 'Sticky note', Icon: StickyNote },
  { tool: 'text', label: 'Text', Icon: Type },
  { tool: 'frame', label: 'Frame', Icon: Frame },
]
const EXTRAS: Placed[] = [
  { tool: 'code', label: 'Code', Icon: Code },
  { tool: 'timer', label: 'Reminder', Icon: AlarmClock },
]

const KIT = {
  Item: ContextMenuItem,
  Shortcut: ContextMenuShortcut,
  Separator: ContextMenuSeparator,
}

const CANVAS_TARGETS =
  '.react-flow__pane, .react-flow__node, .react-flow__edge, .edge-label-place, .react-flow__nodesselection-rect'

function AddItem({
  Icon,
  label,
  shortcut,
  onSelect,
}: {
  Icon: typeof Frame
  label: string
  shortcut?: ShortcutId
  onSelect: () => void
}) {
  return (
    <ContextMenuItem onSelect={onSelect}>
      <Icon className="text-muted-foreground" strokeWidth={1.75} />
      {label}
      {shortcut && <ContextMenuShortcut>{menuKeys(shortcut)}</ContextMenuShortcut>}
    </ContextMenuItem>
  )
}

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
  // Screen point where "Task card" opens its input; the card lands there too.
  const [cardAt, setCardAt] = useState<XYPosition | null>(null)
  const { later, onCloseAutoFocus } = useAfterClose()
  // Pictures land where the menu was opened.
  const imagesAt = useRef<XYPosition | null>(null)
  const images = useImagePicker((files) => {
    if (imagesAt.current) onAddImages(files, imagesAt.current)
  })
  const place = ({ tool, label, Icon }: Placed, point: XYPosition) => (
    <AddItem
      key={tool}
      Icon={Icon}
      label={label}
      shortcut={tool}
      onSelect={later(() => onPlace(tool, point))}
    />
  )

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
        <ContextMenuContent
          className={target?.kind === 'pane' ? 'w-48' : 'w-56'}
          onCloseAutoFocus={onCloseAutoFocus}
        >
          {target?.kind === 'pane' && (
            <>
              <ContextMenuLabel>Add</ContextMenuLabel>
              <AddItem
                Icon={TaskCardIcon}
                label="Task card"
                shortcut="card"
                onSelect={later(() => setCardAt(target.point))}
              />
              {MODULES.map(({ kind, name, Icon }) => (
                <AddItem
                  key={kind}
                  Icon={Icon}
                  label={name}
                  onSelect={later(() => onAddModule(kind, target.point))}
                />
              ))}
              <ContextMenuSeparator />
              {LAYOUT.map((one) => place(one, target.point))}
              <ContextMenuSeparator />
              <AddItem
                Icon={ImagePlus}
                label="Image"
                shortcut="image"
                onSelect={() => {
                  // Opened in the click itself: a picker needs the person's gesture.
                  imagesAt.current = target.point
                  images.open()
                }}
              />
              {EXTRAS.map((one) => place(one, target.point))}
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

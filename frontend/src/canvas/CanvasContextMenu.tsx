import { AlarmClock, Code, Frame, ImagePlus, Shapes, Sticker, StickyNote, Type } from 'lucide-react'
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
import { SHAPES, type ShapeKind } from '@/canvas/shapes'
import { StickerPicker } from '@/canvas/StickerPicker'
import type { StickerChoice } from '@/canvas/stickers'
import { CardSources, ShapeIcon } from '@/canvas/Toolbar'
import { MenuPages } from '@/components/MenuPages'
import { menuKeys, type ShortcutId } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { MODULES } from '@/modules/registry'

export type MenuTarget = { kind: 'pane'; point: XYPosition } | { kind: 'selection' }
export type PlaceTool = 'frame' | 'sticky' | 'text' | 'code' | 'timer'

type Props = {
  /** Nothing opens on a board one can only view. Leaving the menu out would build the board anew. */
  disabled: boolean
  target: MenuTarget | null
  onPlace: (tool: PlaceTool, point: XYPosition) => void
  onAddShape: (kind: ShapeKind, point: XYPosition) => void
  onAddSticker: (choice: StickerChoice, point: XYPosition) => void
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

const SHAPES_PAGE = 'Shape'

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
  disabled,
  target,
  onPlace,
  onAddShape,
  onAddSticker,
  onAddCards,
  onAddModule,
  onAddImages,
  actions,
  children,
}: Props) {
  // Screen point where "Task card" opens its input; the card lands there too.
  const [cardAt, setCardAt] = useState<XYPosition | null>(null)
  const [stickerAt, setStickerAt] = useState<XYPosition | null>(null)
  const [open, setOpen] = useState(false)
  // What was open is over with the right to edit: it must not come back by itself.
  if (disabled && (open || cardAt || stickerAt)) {
    setOpen(false)
    setCardAt(null)
    setStickerAt(null)
  }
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
      {!disabled && images.input}
      <ContextMenu open={open} onOpenChange={setOpen}>
        <ContextMenuTrigger
          asChild
          disabled={disabled}
          className={cn(disabled && 'select-auto')}
          style={disabled ? { WebkitTouchCallout: 'default' } : undefined}
          onContextMenu={(event) => {
            if (disabled) return
            // Zoom controls and node toolbars set no target; a stale one would act on the old spot.
            if (!(event.target as Element).closest(CANVAS_TARGETS)) event.preventDefault()
          }}
        >
          {children}
        </ContextMenuTrigger>
        {!disabled && (
          <ContextMenuContent
            className={target?.kind === 'pane' ? 'w-48' : 'w-56'}
            onCloseAutoFocus={onCloseAutoFocus}
          >
            {target?.kind === 'pane' && (
              <MenuPages
                kit={KIT}
                pages={{
                  [SHAPES_PAGE]: SHAPES.map(({ kind, name }) => (
                    <ContextMenuItem
                      key={kind}
                      onSelect={later(() => onAddShape(kind, target.point))}
                    >
                      <ShapeIcon kind={kind} />
                      {name}
                    </ContextMenuItem>
                  )),
                }}
              >
                {(more) => (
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
                    {more(
                      SHAPES_PAGE,
                      <Shapes className="text-muted-foreground" strokeWidth={1.75} />,
                    )}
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
                    <AddItem
                      Icon={Sticker}
                      label="Sticker"
                      shortcut="sticker"
                      onSelect={later(() => setStickerAt(target.point))}
                    />
                    {EXTRAS.map((one) => place(one, target.point))}
                  </>
                )}
              </MenuPages>
            )}
            {target?.kind === 'selection' && (
              <ActionItems groups={actions} kit={KIT} later={later} />
            )}
          </ContextMenuContent>
        )}
      </ContextMenu>
      {stickerAt && (
        <div className="fixed size-0" style={{ left: stickerAt.x, top: stickerAt.y }}>
          <StickerPicker
            open
            onOpenChange={(open) => !open && setStickerAt(null)}
            onPick={(choice) => onAddSticker(choice, stickerAt)}
          >
            {null}
          </StickerPicker>
        </div>
      )}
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

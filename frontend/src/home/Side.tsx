import {
  CalendarCheck,
  Folder as FolderIcon,
  LayoutDashboard,
  MoreHorizontal,
  Pencil,
  Plus,
  Settings,
  Star,
  Trash2,
  User,
  Users,
} from 'lucide-react'
import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import type { Folder } from '@/api/folders'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { setMyDay } from '@/day/open'
import { formatShortcut } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'
import { openSettings } from '@/settings/store'
import { samePlace, type Place } from './list'
import { useCreateFolder, useDeleteFolder, useRenameFolder } from './organize'

/** What a dragged card or row carries: the board's id. */
export const BOARD_DRAG = 'application/x-tiko-board'

/** A row that opens something over Home instead of choosing boards. */
const ACTION =
  'hover:bg-foreground/5 hidden h-8 shrink-0 border border-transparent items-center gap-2 rounded-md px-2 text-left text-ui outline-none focus-visible:ring-1 focus-visible:ring-ring md:flex'

export type Counts = {
  all: number
  mine: number
  shared: number
  starred: number
  trash: number
  folders: Record<string, number>
}

type Props = {
  demo: boolean
  /** Somebody else's boards are here too, so whose a board is tells them apart. */
  others: boolean
  place: Place
  onPlace: (place: Place) => void
  folders: Folder[]
  counts: Counts
  onDropBoard: (place: Place, boardId: string) => void
}

/** Home's one navigation: My day, whose boards, the starred ones, the person's folders, the trash and
 * Settings. The main menu lies over its top and Help over its bottom, from 768px. */
export function Side({ demo, others, place, onPlace, folders, counts, onDropBoard }: Props) {
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const create = useCreateFolder()
  const rename = useRenameFolder()
  const remove = useDeleteFolder((id) => samePlace(place, { folder: id }) && onPlace('all'))

  const entry = (target: Place, label: string, icon: ReactNode, count: number) => (
    <Entry
      chosen={samePlace(place, target)}
      onChoose={() => onPlace(target)}
      // Whose a board is does not change by dragging it.
      onDropBoard={
        target === 'mine' || target === 'shared'
          ? undefined
          : (boardId) => onDropBoard(target, boardId)
      }
      icon={icon}
      label={label}
      count={count}
    />
  )
  const plus = (className: string) => (
    <Button
      variant="ghost"
      size="icon"
      className={cn('size-6 shrink-0', className)}
      aria-label="New folder"
      onClick={() => setAdding(true)}
    >
      <Plus strokeWidth={1.75} />
    </Button>
  )

  return (
    <nav
      aria-label="Places"
      className={cn(
        'md:bg-tray -mx-4 flex shrink-0 items-center gap-1 overflow-x-auto px-4 [scrollbar-width:none] md:sticky md:top-0 md:mx-0 md:h-dvh md:w-[216px] md:flex-col md:items-stretch md:gap-0.5 md:px-2 md:pb-14',
        // The demo's mark and Sign up take a second row under the main menu.
        demo ? 'md:pt-28' : 'md:pt-16',
      )}
    >
      <button type="button" onClick={() => setMyDay(true)} className={cn(ACTION, 'mb-3')}>
        <CalendarCheck className="text-muted-foreground size-4" strokeWidth={1.75} />
        My day
        <Kbd className="ml-auto">{formatShortcut('day')[0]}</Kbd>
      </button>
      {entry('all', 'All boards', <LayoutDashboard strokeWidth={1.75} />, counts.all)}
      {others && entry('mine', 'Mine', <User strokeWidth={1.75} />, counts.mine)}
      {others && entry('shared', 'Shared with me', <Users strokeWidth={1.75} />, counts.shared)}
      {entry('starred', 'Starred', <Star strokeWidth={1.75} />, counts.starred)}
      <div className="hidden items-center justify-between pt-4 pb-1 pl-2 md:flex">
        <span className="text-muted-foreground text-caption font-medium">Folders</span>
        {plus('')}
      </div>
      {folders.map((folder) =>
        renaming === folder.id ? (
          <FolderField
            key={folder.id}
            initial={folder.name}
            label="Folder name"
            onSave={(name) => name !== folder.name && rename.mutate({ id: folder.id, name })}
            onDone={() => setRenaming(null)}
          />
        ) : (
          <Entry
            key={folder.id}
            chosen={samePlace(place, { folder: folder.id })}
            onChoose={() => onPlace({ folder: folder.id })}
            onDropBoard={(boardId) => onDropBoard({ folder: folder.id }, boardId)}
            icon={<FolderIcon strokeWidth={1.75} />}
            label={folder.name}
            count={counts.folders[folder.id] ?? 0}
            menu={
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-6 md:hidden md:group-focus-within:flex md:group-hover:flex md:data-[state=open]:flex"
                    aria-label={`Actions for ${folder.name}`}
                  >
                    <MoreHorizontal strokeWidth={1.75} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-40">
                  <DropdownMenuItem onSelect={() => setRenaming(folder.id)}>
                    <Pencil strokeWidth={1.75} />
                    Rename
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => remove.mutate(folder)}>
                    <Trash2 strokeWidth={1.75} />
                    Delete folder
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            }
          />
        ),
      )}
      {adding && (
        <FolderField
          initial=""
          label="New folder name"
          onSave={(name) => create.mutate(name)}
          onDone={() => setAdding(false)}
        />
      )}
      {!adding && plus('size-8 border md:hidden')}
      <div className="hidden flex-1 md:block" />
      {entry('trash', 'Trash', <Trash2 strokeWidth={1.75} />, counts.trash)}
      <button type="button" onClick={() => openSettings()} className={ACTION}>
        <Settings className="text-muted-foreground size-4" strokeWidth={1.75} />
        Settings
      </button>
    </nav>
  )
}

type EntryProps = {
  chosen: boolean
  onChoose: () => void
  onDropBoard?: (boardId: string) => void
  icon: ReactNode
  label: string
  count: number
  menu?: ReactNode
}

function Entry({ chosen, onChoose, onDropBoard, icon, label, count, menu }: EntryProps) {
  const [over, setOver] = useState(false)
  const carries = (event: DragEvent) => event.dataTransfer.types.includes(BOARD_DRAG)
  return (
    <div
      className={cn(
        'group relative flex h-8 shrink-0 items-center rounded-md border text-ui md:border-transparent',
        chosen ? 'bg-accent md:bg-card md:shadow-chrome font-medium' : 'hover:bg-foreground/5',
        over && 'bg-accent ring-primary ring-1 ring-dashed',
      )}
      onDragOver={(event) => {
        if (!onDropBoard || !carries(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false)
        const boardId = event.dataTransfer.getData(BOARD_DRAG)
        if (!boardId || !onDropBoard) return
        event.preventDefault()
        onDropBoard(boardId)
      }}
    >
      <button
        type="button"
        onClick={onChoose}
        aria-current={chosen ? 'page' : undefined}
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground"
      >
        {icon}
        <span className="truncate">{label}</span>
        <span
          className={cn(
            'text-muted-foreground ml-auto pl-2 text-caption font-normal tabular-nums',
            menu && 'md:group-focus-within:hidden md:group-hover:hidden',
          )}
        >
          {count}
        </span>
      </button>
      {menu && <div className="flex pr-1">{menu}</div>}
    </div>
  )
}

type FieldProps = {
  initial: string
  label: string
  onSave: (name: string) => void
  onDone: () => void
}

function FolderField({ initial, label, onSave, onDone }: FieldProps) {
  const [name, setName] = useState(initial)
  // Enter closes the field, and the blur that follows must not save it again.
  const done = useRef(false)
  const finish = (save: boolean) => {
    if (done.current) return
    done.current = true
    const trimmed = name.trim()
    if (save && trimmed) onSave(trimmed)
    onDone()
  }
  return (
    // The row itself is the field, in the place and the shape the folder will have.
    <div className="bg-card border-ring flex h-8 shrink-0 items-center gap-2 rounded-md border px-2 max-md:w-44">
      <FolderIcon className="text-muted-foreground size-4 shrink-0" strokeWidth={1.75} />
      <input
        autoFocus
        aria-label={label}
        value={name}
        maxLength={60}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish(true)
          else if (event.key === 'Escape') finish(false)
        }}
        onBlur={() => finish(true)}
        onFocus={(event) => event.target.select()}
        placeholder="Folder name"
        className="placeholder:text-muted-foreground w-full min-w-0 bg-transparent text-ui outline-none"
      />
    </div>
  )
}

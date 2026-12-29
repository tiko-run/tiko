import {
  Check,
  Copy,
  Download,
  Folder as FolderIcon,
  FolderInput,
  FolderMinus,
  History,
  Pencil,
  Share2,
  SquareArrowOutUpRight,
  Star,
  StarOff,
  Trash2,
  Vote,
  type LucideIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { canEdit, downloadBoard, type BoardSummary } from '@/api/boards'
import type { Folder } from '@/api/folders'
import { MenuPages } from '@/components/MenuPages'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'

const KITS = {
  dropdown: { Item: DropdownMenuItem, Separator: DropdownMenuSeparator },
  context: { Item: ContextMenuItem, Separator: ContextMenuSeparator },
}

/** What can be done with a board; an action left out is not offered in that place. */
export type BoardMenuActions = {
  open?: () => void
  rename: () => void
  star: (starred: boolean) => void
  duplicate: () => void
  move: (folderId: string | null) => void
  share?: () => void
  copies?: () => void
  votes?: () => void
  trash: () => void
}

type Props = {
  kind: keyof typeof KITS
  board: BoardSummary
  folders: Folder[]
  actions: BoardMenuActions
  /** What else the menu holds, under the actions; gone while folders are picked. */
  children?: ReactNode
}

const FOLDERS = 'Move to folder'

/** One list for a board wherever its menu opens: on Home and on the board itself. */
export function BoardMenuItems({ kind, board, folders, actions, children }: Props) {
  const kit = KITS[kind]
  const { Item, Separator } = kit
  const inside = folders.find((folder) => folder.id === board.folder_id)
  const item = (label: string, Icon: LucideIcon, run?: () => void) =>
    run && (
      <Item onSelect={run}>
        <Icon strokeWidth={1.75} />
        {label}
      </Item>
    )
  return (
    <MenuPages
      kit={kit}
      pages={{
        [FOLDERS]: (
          <>
            {folders.length === 0 && <Item disabled>No folders yet</Item>}
            {folders.map((folder) => (
              // Names may repeat, so a folder is known by its id.
              <Item
                key={folder.id}
                onSelect={() => folder.id !== inside?.id && actions.move(folder.id)}
              >
                <FolderIcon strokeWidth={1.75} />
                <span className="truncate">{folder.name}</span>
                {folder.id === inside?.id && <Check strokeWidth={1.75} className="ml-auto" />}
              </Item>
            ))}
            {inside && (
              <>
                <Separator />
                <Item onSelect={() => actions.move(null)}>
                  <FolderMinus strokeWidth={1.75} />
                  No folder
                </Item>
              </>
            )}
          </>
        ),
      }}
    >
      {(more) => (
        <>
          {item('Open', SquareArrowOutUpRight, actions.open)}
          {canEdit(board.my_role) && item('Rename', Pencil, actions.rename)}
          {board.starred
            ? item('Unstar', StarOff, () => actions.star(false))
            : item('Star', Star, () => actions.star(true))}
          {item('Duplicate', Copy, actions.duplicate)}
          {more(FOLDERS, <FolderInput strokeWidth={1.75} />)}
          {item('Share', Share2, actions.share)}
          {item('Export', Download, () => downloadBoard(board.id))}
          {item('Past votes', Vote, actions.votes)}
          {item('Saved copies…', History, actions.copies)}
          {board.my_role === 'owner' && (
            <>
              <Separator />
              <Item variant="destructive" onSelect={actions.trash}>
                <Trash2 strokeWidth={1.75} />
                Move to trash…
              </Item>
            </>
          )}
          {children}
        </>
      )}
    </MenuPages>
  )
}

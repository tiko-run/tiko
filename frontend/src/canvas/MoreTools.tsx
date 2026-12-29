import { AlarmClock, Code, ImagePlus, Plus, Sticker, type LucideIcon } from 'lucide-react'
import { Fragment, useRef, useState } from 'react'
import { useAfterClose } from '@/canvas/actions'
import { Button } from '@/components/ui/button'
import { toolLook } from '@/canvas/ToolKnob'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { menuKeys, SHORTCUTS, withShortcut, type ShortcutId } from '@/lib/shortcuts'
import { MODULES } from '@/modules/registry'

type Item = {
  id: string
  name: string
  description: string
  Icon: LucideIcon
  shortcut?: ShortcutId
  run: () => void
  /** Runs once the menu has closed: what it opens needs the focus. */
  after?: boolean
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The tool from this menu that is in use: the button shows its icon meanwhile. */
  active: 'code' | 'timer' | 'sticker' | null
  onTool: (tool: 'code' | 'timer') => void
  onImage: () => void
  onStickers: () => void
  onModule: (kind: string) => void
}

const ACTIVE = { code: Code, timer: AlarmClock, sticker: Sticker }

/** The tools people take now and then, by name; a new one goes here, not on the toolbar. */
export function MoreTools({
  open,
  onOpenChange,
  active,
  onTool,
  onImage,
  onStickers,
  onModule,
}: Props) {
  const { later, onCloseAutoFocus } = useAfterClose()
  // What the menu was closed with, for the getting started hints; it outdoes the tool in use, which
  // may be from before, until that changes.
  const chosen = useRef<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [was, setWas] = useState(active)
  if (active !== was) {
    setWas(active)
    setPicked(null)
  } else if (open && picked) setPicked(null)
  const groups: { name: string; items: Item[] }[] = [
    {
      name: 'Plan',
      items: [
        ...MODULES.map(({ kind, name, description, Icon }) => ({
          id: kind,
          name,
          description,
          Icon,
          run: () => onModule(kind),
        })),
        {
          id: 'timer',
          name: 'Reminder',
          description: 'Goes off later or on a status change.',
          Icon: AlarmClock,
          shortcut: 'timer',
          run: () => onTool('timer'),
        },
      ],
    },
    {
      name: 'Media',
      items: [
        {
          id: 'image',
          name: 'Image',
          description: 'Upload a file, or just paste one.',
          Icon: ImagePlus,
          shortcut: 'image',
          run: onImage,
        },
        {
          id: 'sticker',
          name: 'Sticker',
          description: "An animated emoji or your team's own.",
          Icon: Sticker,
          shortcut: 'sticker',
          run: onStickers,
          after: true,
        },
      ],
    },
    {
      name: 'Text',
      items: [
        {
          id: 'code',
          name: 'Code',
          description: 'A snippet in the colors of its language.',
          Icon: Code,
          shortcut: 'code',
          run: () => onTool('code'),
        },
      ],
    },
  ]
  const Icon = active ? ACTIVE[active] : Plus

  return (
    // Not modal: the hint of the getting started list beside it can still be closed.
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        if (!next) setPicked(chosen.current ?? 'nothing')
        chosen.current = null
        onOpenChange(next)
      }}
      modal={false}
    >
      <DropdownMenuTrigger asChild>
        <Button
          {...toolLook(active !== null, open)}
          aria-label={SHORTCUTS.module.label}
          aria-pressed={active !== null}
          title={withShortcut('module')}
          data-tour="tool-more"
          data-picked={picked ?? active ?? undefined}
        >
          <Icon className="size-[18px]" strokeWidth={1.75} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        sideOffset={10}
        align="end"
        className="w-80"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {groups.map(({ name: title, items }, index) => (
          <Fragment key={title}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuLabel>{title}</DropdownMenuLabel>
            {items.map(({ id, name, description, Icon: ItemIcon, shortcut, run, after }) => (
              <DropdownMenuItem
                key={id}
                className="gap-3"
                aria-label={name}
                onSelect={() => {
                  chosen.current = id
                  ;(after ? later(run) : run)()
                }}
              >
                <span className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-md">
                  <ItemIcon className="size-[18px]" strokeWidth={1.75} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium">{name}</span>
                  <span className="text-muted-foreground text-xs">{description}</span>
                </span>
                {shortcut && <DropdownMenuShortcut>{menuKeys(shortcut)}</DropdownMenuShortcut>}
              </DropdownMenuItem>
            ))}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

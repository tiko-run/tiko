import {
  Bold,
  Italic,
  Link,
  List,
  ListOrdered,
  Strikethrough,
  Type,
  Unlink,
  type LucideIcon,
} from 'lucide-react'
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useBarLayout } from '@/canvas/SelectionBar'
import { TEXT_TOOLS, useTextSession, type LinkDraft, type TextSession } from '@/canvas/text-editing'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { shortAddress } from '@/lib/board-links'
import { safeHref } from '@/lib/marks'
import { withShortcut, type ShortcutId } from '@/lib/shortcuts'

const tools = { [TEXT_TOOLS]: '' }

type Props = {
  session: TextSession
  /** The name of a board or an element an address of this tiko leads to. */
  nameOf: (href: string) => string | null
}

/** The bar of whatever text is edited now. */
export function ActiveTextBar({ nameOf }: Pick<Props, 'nameOf'>) {
  const session = useTextSession()
  return session && <TextBar session={session} nameOf={nameOf} />
}

// Keys pressed on a button here are not the board's: Backspace must not delete the note.
const ownKeys = { onKeyDown: (event: KeyboardEvent) => event.stopPropagation() }

/** The bar of an element while its text is edited: looks of the selected words. */
export function TextBar({ session, nameOf }: Props) {
  const layout = useBarLayout([session.id])
  if (!layout.shown) return null
  const { bar, box, laidOut, left, top, above } = layout
  const { on, list, link, draft } = session
  return (
    <div
      ref={bar}
      {...tools}
      role="toolbar"
      aria-label="Text formatting"
      {...ownKeys}
      // A press between the buttons must not end the editing either.
      onMouseDown={(event) => {
        if (event.currentTarget.contains(event.target as Node)) event.preventDefault()
      }}
      className="nokey bg-card absolute z-10 flex w-max -translate-x-1/2 items-center gap-0.5 rounded-lg border p-1 shadow-md"
      style={{ left, top, maxWidth: laidOut ? box.width - 16 : undefined }}
    >
      <span className="text-muted-foreground flex px-2">
        <Type className="size-4" strokeWidth={1.75} />
      </span>
      <Tool Icon={Bold} id="textBold" on={on.bold} run={() => session.toggle('bold')} />
      <Tool Icon={Italic} id="textItalic" on={on.italic} run={() => session.toggle('italic')} />
      <Tool
        Icon={Strikethrough}
        id="textStrike"
        on={on.strike}
        run={() => session.toggle('strike')}
      />
      <Popover open={draft !== null} onOpenChange={(open) => !open && session.closeLink()}>
        <PopoverTrigger asChild>
          <Tool Icon={Link} id="textLink" on={link} run={session.openLink} />
        </PopoverTrigger>
        {draft && (
          <PopoverContent
            {...tools}
            {...ownKeys}
            side={above ? 'top' : 'bottom'}
            sideOffset={8}
            className="nokey w-80 p-3"
            onCloseAutoFocus={(event) => event.preventDefault()}
          >
            <LinkForm session={session} draft={draft} nameOf={nameOf} />
          </PopoverContent>
        )}
      </Popover>
      <span aria-hidden className="bg-border mx-0.5 h-5 w-px" />
      <Tool
        Icon={List}
        label="Bulleted list"
        on={list === 'bullet'}
        run={() => session.toggleList('bullet')}
      />
      <Tool
        Icon={ListOrdered}
        label="Numbered list"
        on={list === 'number'}
        run={() => session.toggleList('number')}
      />
    </div>
  )
}

function Tool({
  Icon,
  id,
  label = id ? '' : undefined,
  on,
  run,
  ...rest
}: {
  Icon: LucideIcon
  id?: ShortcutId
  label?: string
  on: boolean
  run: () => void
}) {
  const title = id ? withShortcut(id) : label
  return (
    <Button
      {...rest}
      variant={on ? 'secondary' : 'ghost'}
      size="icon"
      aria-label={title}
      title={title}
      aria-pressed={on}
      // The words keep their selection: a press here must not take the focus.
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
    >
      <Icon className="size-[18px]" strokeWidth={1.75} />
    </Button>
  )
}

function LinkForm({
  session,
  draft,
  nameOf,
}: {
  session: TextSession
  draft: LinkDraft
  nameOf: Props['nameOf']
}) {
  const [address, setAddress] = useState(draft.href)
  const [words, setWords] = useState(draft.words)
  const [wrong, setWrong] = useState(false)
  const wordsField = useRef<HTMLInputElement>(null)
  const href = safeHref(address)
  const name = href && nameOf(href)
  const looks: [string, string | null][] = [
    ['Short', href && shortAddress(href)],
    ['Full', href],
    ['Title', name],
  ]
  const submit = (event: FormEvent) => {
    event.preventDefault()
    // The board's own forms and shortcuts must not hear it through the portal.
    event.stopPropagation()
    if (!address.trim() && draft.exists) return session.removeLink()
    if (!href) return setWrong(true)
    session.setLink(href, words)
  }
  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="link-address">Address</Label>
        <Input
          id="link-address"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          placeholder="https://…"
          value={address}
          aria-invalid={wrong || undefined}
          aria-describedby={wrong ? 'link-wrong' : undefined}
          onChange={(event) => {
            setAddress(event.target.value)
            setWrong(false)
          }}
        />
        {wrong && (
          <p id="link-wrong" className="text-destructive text-caption">
            Enter a web or mail address.
          </p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="link-words">Text</Label>
        <Input
          ref={wordsField}
          id="link-words"
          autoComplete="off"
          placeholder={href ?? 'Shown in place of the address'}
          value={words}
          onChange={(event) => setWords(event.target.value)}
        />
        <div className="flex gap-1">
          {looks.map(([label, text]) =>
            text ? (
              <Button
                key={label}
                type="button"
                size="sm"
                variant={words === text ? 'secondary' : 'ghost'}
                aria-pressed={words === text}
                className="h-6 px-2 text-caption"
                onClick={() => {
                  setWords(text)
                  // Ready to be typed over, and Enter saves.
                  wordsField.current?.focus()
                }}
              >
                {label}
              </Button>
            ) : null,
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {draft.exists && (
          <Button type="button" size="sm" variant="ghost" onClick={session.removeLink}>
            <Unlink strokeWidth={1.75} />
            Remove link
          </Button>
        )}
        <Button type="submit" size="sm" className="ml-auto">
          {draft.exists ? 'Save' : 'Add link'}
        </Button>
      </div>
    </form>
  )
}

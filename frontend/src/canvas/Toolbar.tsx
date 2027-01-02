import { useMutation, useQuery } from '@tanstack/react-query'
import {
  AlarmClock,
  Code,
  Frame,
  Hand,
  ImagePlus,
  MousePointer2,
  Plus,
  Shapes,
  Sticker,
  StickyNote,
  Type,
  type LucideIcon,
} from 'lucide-react'
import { TaskCardIcon } from '@/components/TaskCardIcon'
import { useState, type FormEvent } from 'react'
import { getCalDav } from '@/api/caldav'
import { getTracker } from '@/api/settings'
import { searchTasks, type Task } from '@/api/tasks'
import { CalDavPicker } from '@/canvas/CalDavPicker'
import { NewTaskForm } from '@/canvas/NewTaskForm'
import { useImagePicker } from '@/canvas/ImagePicker'
import { MoreTools } from '@/canvas/MoreTools'
import { StickerPicker } from '@/canvas/StickerPicker'
import type { StickerChoice } from '@/canvas/stickers'
import { SHAPES, shapePath, type ShapeKind } from '@/canvas/shapes'
import { hasOwnLanguage, OWN_SOURCES, QUERY_SOURCES } from '@/sources/registry'
import {
  errorMessage,
  hasRange,
  MAX_REFS,
  REF_RE,
  resolveAll,
  splitRefs,
  type Resolved,
} from '@/canvas/refs'
import { ToolKnob, toolLook } from '@/canvas/ToolKnob'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { MODULES } from '@/modules/registry'
import { useCommands } from '@/search/commands'
import { JqlInput, keepOpenWhileSuggesting, useJqlCount } from '@/canvas/JqlInput'
import { keepOpenWhileAsking } from '@/canvas/prefixQuestion'
import { SHORTCUTS, useShortcut, withShortcut } from '@/lib/shortcuts'
import { useAutoTour } from '@/onboarding/start'
import { readRecentInputs, rememberInput } from '@/lib/recent-inputs'

export type Tool = 'select' | 'hand' | 'frame' | 'sticky' | 'text' | 'code' | 'shape' | 'timer'

type Direct = { tool: 'select' | 'hand' | 'sticky' | 'text' | 'frame'; Icon: LucideIcon }
const MODES: Direct[] = [
  { tool: 'select', Icon: MousePointer2 },
  { tool: 'hand', Icon: Hand },
]
const PLACED: Direct[] = [
  { tool: 'sticky', Icon: StickyNote },
  { tool: 'text', Icon: Type },
  { tool: 'frame', Icon: Frame },
]

// Tools that place an element; the palette offers them as "Add …".
const PLACE_COMMANDS = [
  { tool: 'sticky', title: 'Add sticky note', Icon: StickyNote },
  { tool: 'text', title: 'Add text', Icon: Type },
  { tool: 'code', title: 'Add code', Icon: Code },
  { tool: 'frame', title: 'Add frame', Icon: Frame },
  { tool: 'timer', title: 'Add reminder', Icon: AlarmClock },
] as const

const Divider = () => <span aria-hidden className="bg-border mx-1 h-5 w-px" />

// Input with a JQL operator that is not just keys and links is a query; a lone typo stays a key.
const JQL_OPERATOR = /[=~<>!]|\b(in|is|was|changed)\b/i

export function isJql(input: string) {
  const refs = splitRefs(input)
  return JQL_OPERATOR.test(input) && !refs.every((ref) => REF_RE.test(ref))
}

const WHAT_YOU_CAN_ADD = 'https://docs.tiko.run/what-you-can-add/'

// How many matches a count reads before it stops counting: the server's MAX_SEARCH.
const COUNTED = 100

// A saved Linear view adds its issues the way a query does.
const LINEAR_VIEW = /^https?:\/\/linear\.app\/[\w-]+\/view\/\S+$/i

function matchCount(total: number | null, estimated: boolean, more: boolean) {
  if (total === null) {
    return more ? `More than ${COUNTED} tasks match, the first ${MAX_REFS} are added.` : ''
  }
  const tasks = `${estimated ? 'About ' : ''}${total} ${total === 1 ? 'task matches' : 'tasks match'}`
  return `${tasks}${total > MAX_REFS ? `, the first ${MAX_REFS} are added` : ''}.`
}

function isQuery(input: string, source?: string) {
  if (hasOwnLanguage(source)) {
    return input.trim() !== '' && !splitRefs(input).every((ref) => /^https?:\/\//i.test(ref))
  }
  return isJql(input) || (source === 'linear' && LINEAR_VIEW.test(input.trim()))
}

async function addFromInput({
  input,
  source,
}: {
  input: string
  source?: string
}): Promise<Resolved> {
  if (!isQuery(input, source)) return resolveAll(splitRefs(input))
  const { tasks, total, estimated, more } = await searchTasks(input.trim(), MAX_REFS, source)
  return { tasks, failed: [], total, estimated, more }
}

/** Takes keys, links or a JQL query; keys that fail stay in the field with their errors. */
export function AddCardForm({
  onAdd,
  onDone,
  source,
  placeholder = 'DEMO-1, DEMO-2',
  listBelow,
}: {
  onAdd: (tasks: Task[]) => void
  onDone: () => void
  /** The tracker a query goes to, when not the instance's. */
  source?: string
  placeholder?: string
  /** Suggestions open under the field, for a form that opens downwards. */
  listBelow?: boolean
}) {
  const [input, setInput] = useState('')
  const [recent, setRecent] = useState(() => readRecentInputs(source))
  const resolve = useMutation({
    mutationFn: addFromInput,
    onSuccess: ({ tasks, failed, total, more }, sent) => {
      if (tasks.length > 0) {
        onAdd(tasks)
        rememberInput(sent.input, sent.source)
        setRecent(readRecentInputs(source))
      }
      // A query that found nothing or more than fits stays open to be narrowed.
      const narrow = tasks.length === 0 || more || (total ?? 0) > tasks.length
      if (total !== undefined && narrow) return
      if (failed.length === 0) onDone()
      else setInput(failed.map((f) => f.ref).join(', '))
    },
  })
  const jql = isQuery(input, source)
  const count = useJqlCount(input, jql && !resolve.isPending && !hasOwnLanguage(source), source)
  const keys = jql ? 0 : splitRefs(input).length
  const tooMany = keys > MAX_REFS

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (input.trim() && !tooMany) resolve.mutate({ input, source })
  }

  const found = resolve.data?.total
  const added = resolve.data?.tasks.length ?? 0
  const errors = tooMany
    ? [`Up to ${MAX_REFS} cards at a time.`]
    : resolve.isError
      ? [errorMessage(resolve.error)]
      : found === 0
        ? ['No tasks match this query.']
        : resolve.data?.more && found == null
          ? [`Added ${added}; more match. Narrow the query to add the rest.`]
          : found != null && found > added
            ? [
                `Added ${added} of ${resolve.data?.estimated ? 'about ' : ''}${found}. Narrow the query to add the rest.`,
              ]
            : (resolve.data?.failed.map((f) => `${f.ref}: ${f.message}`) ?? [])

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <label htmlFor="card-ref" className="sr-only">
        {hasOwnLanguage(source) ? 'Task links or a filter' : 'Issue keys, links or JQL'}
      </label>
      <JqlInput
        id="card-ref"
        value={input}
        onValueChange={setInput}
        recent={recent}
        onPickRecent={(picked) => {
          setInput(picked)
          resolve.mutate({ input: picked, source })
        }}
        source={source}
        placeholder={placeholder}
        listBelow={listBelow}
        autoComplete="off"
        spellCheck={false}
        autoFocus
        disabled={resolve.isPending}
      />
      {errors.length > 0 ? (
        <ul role="alert" className="text-destructive text-ui">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : (
        <p className={cn('text-ui', count.isError ? 'text-destructive' : 'text-muted-foreground')}>
          {!jql ? (
            hasRange(input) ? (
              `${keys} ${keys === 1 ? 'card' : 'cards'} from the range.`
            ) : (
              <>
                {hasOwnLanguage(source) ? 'Links or a filter.' : 'Keys, links or a query.'}{' '}
                <a
                  href={WHAT_YOU_CAN_ADD}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary underline-offset-2 hover:underline"
                >
                  What you can add
                </a>
              </>
            )
          ) : count.isError ? (
            errorMessage(count.error)
          ) : count.data !== undefined ? (
            matchCount(count.data.total, count.data.estimated, count.data.more) ||
            `Query, up to ${MAX_REFS} tasks.`
          ) : (
            `${hasOwnLanguage(source) ? 'Filter' : source ? 'Query' : 'JQL query'}, up to ${MAX_REFS} tasks.`
          )}
        </p>
      )}
    </form>
  )
}

const TAB_KEY = 'tiko.card.tab'

/** The tab used last, so a person who adds the same kind of task finds it open. */
function readTab() {
  try {
    return localStorage.getItem(TAB_KEY) ?? 'keys'
  } catch {
    return 'keys'
  }
}

function keepTab(tab: string) {
  try {
    localStorage.setItem(TAB_KEY, tab)
  } catch {
    // Storage is off: the form opens on the first tab.
  }
}

/** The card form, with a tab for each connected tracker that has a query of its own and for CalDAV lists. */
export function CardSources({
  onAdd,
  onDone,
  listBelow,
}: {
  onAdd: (tasks: Task[]) => void
  onDone: () => void
  listBelow?: boolean
}) {
  const caldav = useQuery({ queryKey: ['caldav'], queryFn: getCalDav })
  const tracker = useQuery({ queryKey: ['tracker'], queryFn: getTracker })
  const [picked, setPicked] = useState(readTab)
  const queries = QUERY_SOURCES.filter(({ id }) => tracker.data?.tokens[id] === 'set')
  const tabs = [
    ['keys', 'Keys and queries'],
    ...OWN_SOURCES.map(({ id, name }) => [id, name]),
    ...queries.map(({ id, name }) => [id, name]),
    ...(caldav.data?.state === 'set' ? [['caldav', 'CalDAV']] : []),
  ]
  // The last one used may be of a tracker that is connected no more.
  const tab = tabs.some(([id]) => id === picked) ? picked : 'keys'
  const query = queries.find(({ id }) => id === tab)
  const own = OWN_SOURCES.find(({ id }) => id === tab)
  const setTab = (value: string) => {
    setPicked(value)
    keepTab(value)
  }
  const picker = (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={tab}
      onValueChange={(value) => value && setTab(value)}
      aria-label="Add cards from"
    >
      {tabs.map(([value, label]) => (
        <ToggleGroupItem key={value} value={value} className="px-3 text-ui">
          {label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
  const form =
    tab === 'caldav' ? (
      <CalDavPicker onAdd={onAdd} onDone={onDone} />
    ) : own ? (
      <NewTaskForm source={own.id} onAdd={onAdd} onDone={onDone} />
    ) : query ? (
      <AddCardForm
        key={query.id}
        onAdd={onAdd}
        onDone={onDone}
        source={query.id}
        placeholder={query.example}
        listBelow={listBelow}
      />
    ) : (
      <AddCardForm key="keys" onAdd={onAdd} onDone={onDone} listBelow={listBelow} />
    )
  return (
    <div className="flex flex-col gap-2">
      {/* A list that opens above the field would cover tabs placed there (#427). */}
      {listBelow ? picker : form}
      {listBelow ? form : picker}
    </div>
  )
}

type Props = {
  tool: Tool
  onTool: (tool: Tool) => void
  /** Picks a shape and switches to the shape tool. */
  onShape: (kind: ShapeKind) => void
  onAddCards: (tasks: Task[]) => void
  onAddModule: (kind: string) => void
  /** Pictures picked from the device, placed in the middle of the view. */
  onImages: (files: File[]) => void
  /** A sticker picked in the panel, placed in the middle of the view. */
  onSticker: (choice: StickerChoice) => void
}

const ICON = { width: 20, height: 14 }

export function ShapeIcon({ kind }: { kind: ShapeKind }) {
  return (
    <svg aria-hidden className="overflow-visible" {...ICON}>
      <path
        d={shapePath(kind, ICON.width, ICON.height)}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function Toolbar({
  tool,
  onTool,
  onShape,
  onAddCards,
  onAddModule,
  onImages,
  onSticker,
}: Props) {
  const [open, setOpen] = useState(false)
  const { input: imagePicker, open: pickImages } = useImagePicker(onImages)
  const [shapesOpen, setShapesOpen] = useState(false)
  const [stickersOpen, setStickersOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  // The toolbar is on screen only on a board the person can edit, where the tour may start.
  useAutoTour()

  useShortcut('select', () => onTool('select'))
  useShortcut('hand', () => onTool('hand'))
  useShortcut('frame', () => onTool('frame'))
  useShortcut('sticky', () => onTool('sticky'))
  useShortcut('text', () => onTool('text'))
  useShortcut('code', () => onTool('code'))
  useShortcut('shape', () => setShapesOpen(true))
  useShortcut('timer', () => onTool('timer'))
  useShortcut('image', pickImages)
  useShortcut('sticker', () => setStickersOpen(true))
  useShortcut('card', () => setOpen(true))
  useShortcut('module', () => setMoreOpen(true))
  useCommands([
    ...PLACE_COMMANDS.map(({ tool: value, title, Icon }) => ({
      id: `tool:${value}`,
      title,
      group: 'Commands' as const,
      Icon,
      shortcut: value,
      run: () => onTool(value),
    })),
    ...SHAPES.map(({ kind, name }) => ({
      id: `shape:${kind}`,
      title: `Add ${name.toLowerCase()}`,
      group: 'Commands' as const,
      Icon: Shapes,
      keywords: 'shape',
      run: () => onShape(kind),
    })),
    {
      id: 'tool:image',
      title: 'Add image',
      group: 'Commands',
      Icon: ImagePlus,
      shortcut: 'image',
      keywords: 'picture screenshot photo gif upload',
      run: pickImages,
    },
    {
      id: 'tool:sticker',
      title: 'Add sticker',
      group: 'Commands',
      Icon: Sticker,
      shortcut: 'sticker',
      keywords: 'emoji gif animated',
      run: () => setStickersOpen(true),
    },
    {
      id: 'tool:card',
      title: 'Add task card',
      group: 'Commands',
      Icon: TaskCardIcon,
      shortcut: 'card',
      keywords: 'task issue key jql jira github',
      run: () => setOpen(true),
    },
    {
      id: 'tool:module',
      title: 'More tools',
      group: 'Commands',
      Icon: Plus,
      shortcut: 'module',
      run: () => setMoreOpen(true),
    },
    ...MODULES.map((def) => ({
      id: `module:${def.kind}`,
      title: `Add ${def.name}`,
      group: 'Commands' as const,
      Icon: def.Icon,
      keywords: 'module',
      run: () => onAddModule(def.kind),
    })),
  ])

  const direct = ({ tool: value, Icon }: Direct) => (
    <Button
      key={value}
      {...toolLook(tool === value)}
      aria-label={SHORTCUTS[value].label}
      aria-pressed={tool === value}
      title={withShortcut(value)}
      onClick={() => onTool(value)}
    >
      <Icon className="size-[18px]" strokeWidth={1.75} />
    </Button>
  )

  return (
    <div className="surface-chrome shadow-float absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 p-1 max-sm:gap-0">
      <ToolKnob tool={stickersOpen ? 'sticker' : tool} />
      {MODES.map(direct)}
      <Divider />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            {...toolLook(false, open)}
            aria-label={SHORTCUTS.card.label}
            title={withShortcut('card')}
            data-tour="tool-card"
          >
            <TaskCardIcon className="size-[18px]" strokeWidth={1.75} />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          sideOffset={10}
          className="w-96 p-2"
          onEscapeKeyDown={keepOpenWhileSuggesting}
          onInteractOutside={keepOpenWhileAsking}
        >
          <CardSources onAdd={onAddCards} onDone={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
      {PLACED.map(direct)}
      <Popover open={shapesOpen} onOpenChange={setShapesOpen}>
        <PopoverTrigger asChild>
          <Button
            {...toolLook(tool === 'shape', shapesOpen)}
            aria-label={SHORTCUTS.shape.label}
            aria-pressed={tool === 'shape'}
            title={withShortcut('shape')}
          >
            <Shapes className="size-[18px]" strokeWidth={1.75} />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side="top"
          sideOffset={10}
          className="grid w-auto grid-cols-4 gap-0.5 p-1"
          // Focus goes to the gallery, not its first shape: opened with a key, that shape would look picked.
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            ;(event.currentTarget as HTMLElement).focus()
          }}
        >
          {SHAPES.map(({ kind, name }) => (
            <Button
              key={kind}
              variant="ghost"
              size="icon"
              aria-label={name}
              title={name}
              onClick={() => {
                onShape(kind)
                setShapesOpen(false)
              }}
            >
              <ShapeIcon kind={kind} />
            </Button>
          ))}
        </PopoverContent>
      </Popover>
      <Divider />
      {imagePicker}
      <StickerPicker open={stickersOpen} onOpenChange={setStickersOpen} onPick={onSticker}>
        <MoreTools
          open={moreOpen}
          onOpenChange={setMoreOpen}
          active={stickersOpen ? 'sticker' : tool === 'code' || tool === 'timer' ? tool : null}
          onTool={onTool}
          onImage={pickImages}
          onStickers={() => setStickersOpen(true)}
          onModule={onAddModule}
        />
      </StickerPicker>
    </div>
  )
}

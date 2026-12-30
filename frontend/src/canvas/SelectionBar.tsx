import { useStore } from '@xyflow/react'
import {
  ALargeSmall,
  AlarmClock,
  Code,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  Bold,
  ChevronDown,
  Ellipsis,
  Frame,
  Image as ImageIcon,
  LayoutTemplate,
  Lock,
  MoveRight,
  Shapes,
  SmilePlus,
  StickyNote,
  Ticket,
  Trash2,
  Type,
  type LucideIcon,
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  FoldVertical,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useLiveTransform } from '@/canvas/live-view'
import {
  fillChoices,
  fillCss,
  fillLabel,
  fillsOf,
  KIND_NAMES,
  kindCounts,
  NO_FILL,
  selectionLabel,
  shares,
  stylesOf,
  type Fill,
  type Kind,
  type Style,
} from '@/canvas/selection-props'
import { ActionItems, pinnedActions, unpinned, useAfterClose, type Action } from '@/canvas/actions'
import type { Alignment, Distribution } from '@/canvas/align'
import { lockOf } from '@/canvas/lock'
import {
  SHAPE_COLORS,
  STROKES,
  FONT_MAX,
  FONT_MIN,
  TEXT_ALIGNS,
  TEXT_VALIGNS,
  TEXT_SIZES,
  type TextAlign,
  type TextValign,
  type AppEdge,
  type AppNode,
  type Turned,
} from '@/canvas/types'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { NumberField } from '@/components/ui/number-field'
import { Slider } from '@/components/ui/slider'
import { ReactionPicker } from '@/canvas/nodes/Reactions'
import type { ReactionId } from '@/canvas/reactions'
import { turnedBounds } from '@/canvas/turn'
import { topOverlayRects, useTopOverlays } from '@/lib/overlays'
import { formatShortcut, withShortcut } from '@/lib/shortcuts'
import { cn } from '@/lib/utils'

const KIND_ICONS: Record<Kind, LucideIcon> = {
  task_card: Ticket,
  frame: Frame,
  sticky: StickyNote,
  shape: Shapes,
  text: Type,
  code: Code,
  image: ImageIcon,
  module: LayoutTemplate,
  timer: AlarmClock,
}

const GAP = 12
const EDGE = 8
// The toolbar keeps its strip of the window; panels at the top are measured instead.
const BOTTOM_CLEAR = 64

type Box = {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

// The box around the nodes on screen, with the size of the canvas; a string, so it compares by value.
function useScreenBox(ids: string[]): Box | null {
  const [tx, ty, zoom] = useLiveTransform()
  const key = useStore((s) => {
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    for (const id of ids) {
      const node = s.nodeLookup.get(id)
      if (!node) continue
      // A turned element reaches past its own box; the bar keeps its distance from what is drawn.
      const { x, y, width, height } = turnedBounds(
        {
          ...node.internals.positionAbsolute,
          width: node.measured.width ?? node.width ?? 0,
          height: node.measured.height ?? node.height ?? 0,
        },
        (node.data as Turned).rotation ?? 0,
      )
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x + width)
      bottom = Math.max(bottom, y + height)
    }
    if (left === Infinity) return ''
    return [
      left * zoom + tx,
      top * zoom + ty,
      right * zoom + tx,
      bottom * zoom + ty,
      s.width,
      s.height,
    ]
      .map(Math.round)
      .join(' ')
  })
  if (!key) return null
  const [left, top, right, bottom, width, height] = key.split(' ').map(Number)
  return { left, top, right, bottom, width, height }
}

type Overlay = { left: number; right: number; bottom: number }

/** Where the bar goes: above the selection when it fits under the top panels it spans, else below. */
export function placeBar(box: Box, size: { width: number; height: number }, overlays: Overlay[]) {
  const laidOut = box.width > 0 && box.height > 0
  const half = size.width / 2
  const center = (box.left + box.right) / 2
  const left = laidOut ? Math.max(EDGE + half, Math.min(center, box.width - EDGE - half)) : center
  // Only the panels over the bar's own span push it down: a corner menu leaves the middle free.
  const clear = overlays
    .filter((o) => o.left < left + half && o.right > left - half)
    .reduce((most, o) => Math.max(most, o.bottom + EDGE), EDGE)
  const above = box.top - GAP - size.height >= clear
  const top = above
    ? box.top - GAP - size.height
    : Math.max(clear, Math.min(box.bottom + GAP, box.height - BOTTOM_CLEAR - size.height))
  return { left, top, above }
}

/** Where a bar for the elements goes, measured from its own size and the panels at the top. */
export function useBarLayout(ids: string[]) {
  const box = useScreenBox(ids)
  // A marquee in progress changes the selection under the bar.
  const selecting = useStore((s) => s.userSelectionActive)
  const bar = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 0, height: 40 })
  const [overlays, setOverlays] = useState<Overlay[]>([])
  const overlaysChanged = useTopOverlays()

  // A selection scrolled out of sight takes its bar along.
  const laidOut = !!box && box.width > 0 && box.height > 0
  const offscreen =
    !!box &&
    laidOut &&
    (box.right < 0 || box.bottom < 0 || box.left > box.width || box.top > box.height)
  // The bar element exists only while this is true: measuring follows it back on screen.
  const mounted = box !== null && !selecting && !offscreen
  // Its own size places it: the bar grows and shrinks with what the selection shares.
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const measure = () =>
      setSize((was) =>
        was.width === el.offsetWidth && was.height === el.offsetHeight
          ? was
          : { width: el.offsetWidth, height: el.offsetHeight },
      )
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [mounted])
  // A resized window moves the top panels; the canvas size follows it.
  const canvasSize = box && `${box.width} ${box.height}`
  useLayoutEffect(() => {
    const origin = bar.current?.offsetParent
    if (!origin) return
    const next = topOverlayRects(origin)
    setOverlays((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next))
  }, [mounted, overlaysChanged, canvasSize])

  if (!mounted) return { shown: false as const }
  return { shown: true as const, bar, box, laidOut, ...placeBar(box, size, overlays) }
}

const swatch = (fill: Fill) => ({ background: fill === 'none' ? NO_FILL : fillCss(fill) })
const Divider = () => <span aria-hidden className="bg-border mx-0.5 h-5 w-px" />

type Props = {
  /** The selected elements, without anchors. */
  nodes: AppNode[]
  onStyle: (style: Style) => void
  /** A style to show on the selection before it is picked; null takes it back. */
  onPreview: (style: Style | null) => void
  onNarrow: (kind: Kind) => void
  /** How many selected elements move on their own; align needs two, distribute three. */
  movable: number
  onAlign: (how: Alignment | Distribution) => void
  /** Set when every selected element takes reactions and the person may react. */
  onReact?: (id: ReactionId) => void
  /** Everything the selection can do: the bar shows a few by itself, its menu the rest. */
  actions: Action[][]
  /** Set when all of it is locked: who locked it, if known. */
  locked?: { by: string | null }
  /** The selected module's own controls, right after its name; null when it has none. */
  controls?: (side: 'top' | 'bottom') => ReactNode
}

/** One bar for whatever is selected: only the properties every selected element has. */
export function SelectionBar({
  nodes,
  onStyle,
  onPreview,
  onNarrow,
  movable,
  onAlign,
  onReact,
  actions,
  locked,
  controls,
}: Props) {
  const layout = useBarLayout(nodes.map((n) => n.id))
  const [open, setOpen] = useState<Menu | null>(null)
  const { later, onCloseAutoFocus } = useAfterClose()
  useEffect(() => () => onPreview(null), [onPreview])

  if (!layout.shown) return null
  const { bar, box, laidOut, left, top, above } = layout

  const kinds = kindCounts(nodes)
  // Edits skip locked elements, so the controls show the values of the others.
  const free = nodes.filter((n) => !lockOf(n))
  const choices = fillChoices(free)
  const fills = fillsOf(free)
  const opacities = shares(free, 'opacity') ? stylesOf(free, 'opacity') : []
  const strokes = shares(free, 'stroke') ? stylesOf(free, 'stroke') : []
  const dashed = free.every((n) => n.type === 'shape' && n.data.dash)
  const sizes = shares(free, 'size') ? stylesOf(free, 'size') : []
  const bold = shares(free, 'bold') ? stylesOf(free, 'bold') : []
  const fonts = shares(free, 'font') ? stylesOf(free, 'font') : []
  const sides = shares(free, 'align') ? stylesOf(free, 'align') : []
  const levels = shares(free, 'valign') ? stylesOf(free, 'valign') : []
  const looks = [choices, opacities, strokes].some((values) => values.length > 0)
  const pinned = pinnedActions(actions, {
    kinds: kinds.map((one) => one.kind),
    count: nodes.length,
    locked: locked !== undefined,
  })
  // One value marks its choice as picked; several mark none.
  const only = <T,>(values: T[], value: T) => values.length === 1 && values[0] === value
  const pick = (style: Style) => {
    onPreview(null)
    onStyle(style)
  }
  const popover = (name: Menu) => ({
    open: open === name,
    onOpenChange: (next: boolean) => {
      setOpen(next ? name : null)
      if (!next) onPreview(null)
    },
  })
  // Away from the selection, so a popover never covers what it changes.
  const side = above ? 'top' : 'bottom'
  const KindIcon = KIND_ICONS[kinds[0].kind]
  const own = controls?.(side)

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Selection"
      className="surface-chrome shadow-float absolute z-10 flex w-max -translate-x-1/2 flex-wrap items-center justify-center gap-0.5 p-1"
      // A canvas narrower than the bar wraps it instead of pushing controls off screen.
      style={{ left, top, maxWidth: laidOut ? box.width - 2 * EDGE : undefined }}
    >
      {kinds.length === 1 ? (
        <span
          role="img"
          aria-label={selectionLabel(nodes)}
          title={selectionLabel(nodes)}
          className="text-muted-foreground flex items-center gap-1 px-2 text-xs tabular-nums"
        >
          <KindIcon className="size-4" strokeWidth={1.75} />
          {nodes.length > 1 && nodes.length}
        </span>
      ) : (
        <Popover {...popover('filter')}>
          <PopoverTrigger asChild>
            <Button
              variant={open === 'filter' ? 'secondary' : 'ghost'}
              className="gap-1 px-2 text-xs"
              aria-label={`Filter ${selectionLabel(nodes)}`}
            >
              {selectionLabel(nodes)}
              <ChevronDown className="size-3.5" strokeWidth={1.75} />
            </Button>
          </PopoverTrigger>
          <PopoverContent side={side} sideOffset={8} align="start" className="w-48 gap-0 p-1">
            {kinds.map(({ kind, count }) => {
              const Icon = KIND_ICONS[kind]
              return (
                <Button
                  key={kind}
                  variant="ghost"
                  className="justify-start gap-2 px-2 font-normal"
                  onClick={() => {
                    setOpen(null)
                    onNarrow(kind)
                  }}
                >
                  <Icon className="size-4" strokeWidth={1.75} />
                  {KIND_NAMES[kind][1]}
                  <span className="text-muted-foreground ml-auto text-xs tabular-nums">
                    {count}
                  </span>
                </Button>
              )
            })}
          </PopoverContent>
        </Popover>
      )}
      {locked && (
        <span className="text-muted-foreground flex items-center gap-1.5 px-2 text-xs whitespace-nowrap">
          <Lock className="size-3.5" strokeWidth={1.75} />
          {locked.by ? `Locked by ${locked.by}` : 'Locked'}
        </span>
      )}
      {own && (
        <>
          <Divider />
          {own}
        </>
      )}
      {(looks || fonts.length > 0) && <Divider />}
      {looks && (
        <Popover {...popover('look')}>
          <PopoverTrigger asChild>
            <Button
              variant={open === 'look' ? 'secondary' : 'ghost'}
              className="px-2 text-xs tabular-nums"
              aria-label={choices.length > 0 ? 'Color' : 'Opacity'}
              title={choices.length > 0 ? 'Color' : 'Opacity'}
            >
              {choices.length > 0 ? (
                <span className="flex pl-2">
                  {fills.slice(0, 3).map((fill) => (
                    <span
                      key={fill}
                      className="-ml-2 size-4 rounded-full border"
                      style={swatch(fill)}
                    />
                  ))}
                </span>
              ) : opacities.length === 1 ? (
                `${opacities[0]}%`
              ) : (
                'Mixed'
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent side={side} sideOffset={8} className="w-60 gap-3 p-3">
            {choices.length > 0 && (
              <div className="flex justify-between" onPointerLeave={() => onPreview(null)}>
                {choices.map((fill) => (
                  <button
                    key={fill}
                    type="button"
                    aria-label={fillLabel(fill)}
                    title={fillLabel(fill)}
                    aria-pressed={only(fills, fill)}
                    onPointerEnter={() => onPreview({ color: fill })}
                    onClick={() => pick({ color: fill })}
                    className={cn(
                      'size-5 rounded-full border',
                      only(fills, fill) && 'ring-primary ring-2 ring-offset-1',
                    )}
                    style={swatch(fill)}
                  />
                ))}
              </div>
            )}
            {opacities.length > 0 && (
              <OpacitySlider
                start={Math.max(...opacities)}
                mixed={opacities.length > 1}
                onSlide={(opacity) => onPreview({ opacity })}
                onPick={(opacity) => pick({ opacity })}
              />
            )}
            {strokes.length > 0 && (
              <div className="flex items-center gap-0.5" onPointerLeave={() => onPreview(null)}>
                {STROKES.map((stroke) => (
                  <Choice
                    key={stroke}
                    label={`${stroke}px outline`}
                    pressed={only(strokes, stroke)}
                    onPreview={() => onPreview({ stroke })}
                    onPick={() => pick({ stroke })}
                  >
                    <Line width={stroke} />
                  </Choice>
                ))}
                <Divider />
                <Choice
                  label="Dashed"
                  pressed={dashed}
                  onPreview={() => onPreview({ dash: !dashed })}
                  onPick={() => pick({ dash: !dashed })}
                >
                  <Line width={1.5} dashed />
                </Choice>
              </div>
            )}
          </PopoverContent>
        </Popover>
      )}
      {fonts.length > 0 && (
        <Popover {...popover('text')}>
          <PopoverTrigger asChild>
            <Button
              variant={open === 'text' ? 'secondary' : 'ghost'}
              className="gap-1 px-2 text-xs tabular-nums"
              aria-label="Text"
              title="Text size, bold and alignment"
            >
              <ALargeSmall className="size-[18px]" strokeWidth={1.75} />
              {fonts.length === 1 && fonts[0]}
            </Button>
          </PopoverTrigger>
          <PopoverContent
            side={side}
            sideOffset={8}
            className="w-auto gap-2 p-2"
            onPointerLeave={() => onPreview(null)}
          >
            <div className="flex items-center gap-1">
              <NumberField
                aria-label="Text size in pixels"
                name="text size"
                placeholder="Mixed"
                min={FONT_MIN}
                max={FONT_MAX}
                value={fonts.length === 1 ? fonts[0] : undefined}
                onChange={(font) => pick({ font })}
              />
              <Divider />
              <Button
                variant={only(bold, true) ? 'secondary' : 'ghost'}
                size="icon"
                aria-label="Bold"
                title="Bold"
                aria-pressed={only(bold, true)}
                onClick={() => pick({ bold: !only(bold, true) })}
              >
                <Bold className="size-[18px]" strokeWidth={only(bold, true) ? 2.5 : 1.75} />
              </Button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {TEXT_SIZES.map((size) => (
                <Choice
                  key={size}
                  label={SIZE_NAMES[size]}
                  pressed={only(sizes, size)}
                  onPreview={() => onPreview({ size })}
                  onPick={() => pick({ size })}
                  wide
                >
                  {SIZE_NAMES[size]}
                </Choice>
              ))}
            </div>
            <div className="flex items-center gap-1">
              {TEXT_ALIGNS.map((align) => {
                const { label, Icon } = SIDES[align]
                return (
                  <Choice
                    key={align}
                    label={label}
                    pressed={only(sides, align)}
                    onPreview={() => onPreview({ align })}
                    onPick={() => pick({ align })}
                  >
                    <Icon className="size-[18px]" strokeWidth={1.75} />
                  </Choice>
                )
              })}
              <Divider />
              {TEXT_VALIGNS.map((valign) => {
                const { label, Icon } = LEVELS[valign]
                return (
                  <Choice
                    key={valign}
                    label={label}
                    pressed={only(levels, valign)}
                    onPreview={() => onPreview({ valign })}
                    onPick={() => pick({ valign })}
                  >
                    <Icon className="size-[18px]" strokeWidth={1.75} />
                  </Choice>
                )
              })}
            </div>
          </PopoverContent>
        </Popover>
      )}
      {movable >= 2 && (
        <>
          <Divider />
          <Popover {...popover('align')}>
            <PopoverTrigger asChild>
              <Button
                variant={open === 'align' ? 'secondary' : 'ghost'}
                size="icon"
                aria-label="Align"
                title="Align"
              >
                <AlignStartVertical className="size-[18px]" strokeWidth={1.75} />
              </Button>
            </PopoverTrigger>
            <PopoverContent side={side} sideOffset={8} className="w-auto flex-row gap-0.5 p-1">
              {ALIGNMENTS.map(({ how, label, Icon }) => (
                <IconButton key={how} Icon={Icon} label={label} onClick={() => onAlign(how)} />
              ))}
              {movable >= 3 && (
                <>
                  <Divider />
                  {DISTRIBUTIONS.map(({ how, label, Icon }) => (
                    <IconButton key={how} Icon={Icon} label={label} onClick={() => onAlign(how)} />
                  ))}
                </>
              )}
            </PopoverContent>
          </Popover>
        </>
      )}
      <Divider />
      {/* One element has the same button at its corner. */}
      {onReact && nodes.length > 1 && (
        <Popover {...popover('react')}>
          <PopoverTrigger asChild>
            <Button
              variant={open === 'react' ? 'secondary' : 'ghost'}
              size="icon"
              aria-label="React"
              title="React"
            >
              <SmilePlus className="size-[18px]" strokeWidth={1.75} />
            </Button>
          </PopoverTrigger>
          <PopoverContent side={side} sideOffset={8} className="w-auto p-1">
            <ReactionPicker
              onPick={(id) => {
                setOpen(null)
                onReact(id)
              }}
            />
          </PopoverContent>
        </Popover>
      )}
      {pinned.map(({ id, label, Icon, shortcut, run }) => (
        <IconButton
          key={id}
          Icon={Icon}
          label={label}
          title={shortcut && `${label} (${formatShortcut(shortcut)[0].join('+')})`}
          onClick={run}
        />
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="More actions" title="More actions">
            <Ellipsis className="size-[18px]" strokeWidth={1.75} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={side}
          sideOffset={8}
          align="end"
          className="w-56"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <ActionItems groups={unpinned(actions, pinned)} kit={KIT} later={later} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

const SIDES: Record<TextAlign, { label: string; Icon: LucideIcon }> = {
  left: { label: 'Text left', Icon: AlignLeft },
  center: { label: 'Text centered', Icon: AlignCenter },
  right: { label: 'Text right', Icon: AlignRight },
}

const LEVELS: Record<TextValign, { label: string; Icon: LucideIcon }> = {
  top: { label: 'Text at the top', Icon: ArrowUpToLine },
  middle: { label: 'Text in the middle', Icon: FoldVertical },
  bottom: { label: 'Text at the bottom', Icon: ArrowDownToLine },
}

const KIT = {
  Item: DropdownMenuItem,
  Shortcut: DropdownMenuShortcut,
  Separator: DropdownMenuSeparator,
}

const SIZE_NAMES = { small: 'Small', medium: 'Medium', large: 'Large' } as const

type ArrowBarProps = {
  /** The selected arrows; the bar shows for arrows selected on their own. */
  edges: AppEdge[]
  onStyle: (style: Pick<Style, 'color' | 'size'>) => void
  onPreview: (style: Pick<Style, 'color' | 'size'> | null) => void
  /** Set when one arrow without a label is selected. */
  onAddLabel?: () => void
  onDelete: () => void
}

/** The bar for arrows: the look of their labels, when every one has a label. */
export function ArrowBar({ edges, onStyle, onPreview, onAddLabel, onDelete }: ArrowBarProps) {
  const ends = [...new Set(edges.flatMap((e) => [e.source, e.target]))]
  const layout = useBarLayout(ends)
  const [open, setOpen] = useState<Menu | null>(null)
  useEffect(() => () => onPreview(null), [onPreview])

  if (!layout.shown) return null
  const { bar, box, laidOut, left, top, above } = layout
  const labels = edges.map((e) => e.data?.label)
  const labelled = labels.every(Boolean)
  const fills = SHAPE_COLORS.filter((fill) =>
    labels.some((label) => (label?.color ?? 'none') === fill),
  )
  const sizes = [...new Set(labels.map((label) => label?.size ?? 'medium'))]
  const pick = (style: Pick<Style, 'color' | 'size'>) => {
    onPreview(null)
    onStyle(style)
  }
  const popover = (name: Menu) => ({
    open: open === name,
    onOpenChange: (next: boolean) => {
      setOpen(next ? name : null)
      if (!next) onPreview(null)
    },
  })
  const side = above ? 'top' : 'bottom'

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Selection"
      className="surface-chrome shadow-float absolute z-10 flex w-max -translate-x-1/2 flex-wrap items-center justify-center gap-0.5 p-1"
      style={{ left, top, maxWidth: laidOut ? box.width - 2 * EDGE : undefined }}
    >
      <span className="text-muted-foreground flex items-center gap-1.5 px-2 text-xs whitespace-nowrap">
        <MoveRight className="size-4" strokeWidth={1.75} />
        {edges.length === 1 ? 'Arrow' : `${edges.length} arrows`}
      </span>
      {labelled && (
        <>
          <Divider />
          <Popover {...popover('fill')}>
            <PopoverTrigger asChild>
              <Button
                variant={open === 'fill' ? 'secondary' : 'ghost'}
                size="icon"
                aria-label="Color"
                title="Color"
              >
                <span className="flex">
                  {fills.slice(0, 3).map((fill) => (
                    <span
                      key={fill}
                      className="-ml-2 size-4 rounded-full border first:ml-0"
                      style={swatch(fill)}
                    />
                  ))}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side={side}
              sideOffset={8}
              className="w-auto flex-row gap-1 p-1.5"
              onPointerLeave={() => onPreview(null)}
            >
              {SHAPE_COLORS.map((fill) => (
                <button
                  key={fill}
                  type="button"
                  aria-label={fillLabel(fill)}
                  title={fillLabel(fill)}
                  aria-pressed={fills.length === 1 && fills[0] === fill}
                  onPointerEnter={() => onPreview({ color: fill })}
                  onClick={() => pick({ color: fill })}
                  className={cn(
                    'size-5 rounded-full border',
                    fills.length === 1 && fills[0] === fill && 'ring-primary ring-2 ring-offset-1',
                  )}
                  style={swatch(fill)}
                />
              ))}
            </PopoverContent>
          </Popover>
          <Popover {...popover('size')}>
            <PopoverTrigger asChild>
              <Button
                variant={open === 'size' ? 'secondary' : 'ghost'}
                size="icon"
                aria-label="Text"
                title="Text size"
              >
                <ALargeSmall className="size-[18px]" strokeWidth={1.75} />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              side={side}
              sideOffset={8}
              className="w-32 gap-0 p-1"
              onPointerLeave={() => onPreview(null)}
            >
              {TEXT_SIZES.map((size) => (
                <Choice
                  key={size}
                  label={SIZE_NAMES[size]}
                  pressed={sizes.length === 1 && sizes[0] === size}
                  onPreview={() => onPreview({ size })}
                  onPick={() => pick({ size })}
                  wide
                >
                  {SIZE_NAMES[size]}
                </Choice>
              ))}
            </PopoverContent>
          </Popover>
        </>
      )}
      <Divider />
      {onAddLabel && (
        <IconButton
          Icon={Type}
          label="Add label"
          title={withShortcut('labelArrow')}
          onClick={onAddLabel}
        />
      )}
      <IconButton Icon={Trash2} label="Delete" onClick={onDelete} />
    </div>
  )
}

type Menu = 'filter' | 'look' | 'text' | 'fill' | 'size' | 'align' | 'react'

const ALIGNMENTS: { how: Alignment; label: string; Icon: LucideIcon }[] = [
  { how: 'left', label: 'Align left', Icon: AlignStartVertical },
  { how: 'center', label: 'Align center', Icon: AlignCenterVertical },
  { how: 'right', label: 'Align right', Icon: AlignEndVertical },
  { how: 'top', label: 'Align top', Icon: AlignStartHorizontal },
  { how: 'middle', label: 'Align middle', Icon: AlignCenterHorizontal },
  { how: 'bottom', label: 'Align bottom', Icon: AlignEndHorizontal },
]

const DISTRIBUTIONS: { how: Distribution; label: string; Icon: LucideIcon }[] = [
  { how: 'horizontal', label: 'Distribute horizontally', Icon: AlignHorizontalSpaceBetween },
  { how: 'vertical', label: 'Distribute vertically', Icon: AlignVerticalSpaceBetween },
]

// The slider moves the selection for this person only; letting go saves it as one undo step.
function OpacitySlider({
  start,
  mixed,
  onSlide,
  onPick,
}: {
  start: number
  mixed: boolean
  onSlide: (opacity: number) => void
  onPick: (opacity: number) => void
}) {
  const [value, setValue] = useState(start)
  const [moved, setMoved] = useState(false)
  // An undo while the popover is open moves the selection under the slider.
  const [was, setWas] = useState({ start, mixed })
  if (start !== was.start || mixed !== was.mixed) {
    setWas({ start, mixed })
    setValue(start)
    setMoved(false)
  }
  return (
    <div className="flex items-center gap-3">
      <Slider
        aria-label="Opacity"
        min={10}
        max={100}
        step={5}
        value={[value]}
        onValueChange={([next]) => {
          setValue(next)
          setMoved(true)
          onSlide(next)
        }}
        onValueCommit={([next]) => onPick(next)}
      />
      <span className="text-muted-foreground w-9 text-right text-xs tabular-nums">
        {mixed && !moved ? 'Mixed' : `${value}%`}
      </span>
    </div>
  )
}

function Choice({
  label,
  pressed,
  onPreview,
  onPick,
  wide = false,
  children,
}: {
  label: string
  pressed: boolean
  onPreview: () => void
  onPick: () => void
  /** A word instead of an icon. */
  wide?: boolean
  children: ReactNode
}) {
  return (
    <Button
      variant={pressed ? 'secondary' : 'ghost'}
      size={wide ? 'default' : 'icon'}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onPointerEnter={onPreview}
      onClick={onPick}
      className={cn(wide && 'px-2 text-xs font-normal')}
    >
      {children}
    </Button>
  )
}

const Line = ({ width, dashed = false }: { width: number; dashed?: boolean }) => (
  <svg aria-hidden width="18" height="18" viewBox="0 0 18 18">
    <path
      d="M2 9H16"
      stroke="currentColor"
      strokeWidth={width}
      strokeDasharray={dashed ? '3 2.5' : undefined}
    />
  </svg>
)

function IconButton({
  Icon,
  label,
  title = label,
  onClick,
}: {
  Icon: LucideIcon
  label: string
  title?: string
  onClick: () => void
}) {
  return (
    <Button variant="ghost" size="icon" aria-label={label} title={title} onClick={onClick}>
      <Icon className="size-[18px]" strokeWidth={1.75} />
    </Button>
  )
}

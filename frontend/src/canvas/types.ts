import type { Edge, Node } from '@xyflow/react'
import type { ShapeKind } from '@/canvas/shapes'
import type { CodeLanguage } from '@/canvas/code/languages'

/** The id of the person who locked the element in place; absent when it moves freely. */
export type Lockable = { lock?: string }

/** Elements with the same `group` are selected and moved together. */
export type Grouped = { group?: string }

// `source` is the tracker of `key`; cards saved before trackers could be mixed have none.
export type TaskCardData = { key: string; source?: string; collapsed?: boolean } & Lockable &
  Grouped
export type TaskCardNode = Node<TaskCardData, 'task_card'>

export const STICKY_COLORS = ['yellow', 'orange', 'pink', 'violet', 'blue', 'green'] as const
export type StickyColor = (typeof STICKY_COLORS)[number]

// Style fields are left out until someone sets them, so an older board keeps its look.
export const STROKES = [1, 1.5, 3] as const
export type Stroke = (typeof STROKES)[number]
export const TEXT_SIZES = ['small', 'medium', 'large'] as const
export type TextSize = (typeof TEXT_SIZES)[number]
/** Font sizes in pixels at 100% zoom, and where the text sits in its element. */
export const FONT_MIN = 8
export const FONT_MAX = 144
export const TEXT_ALIGNS = ['left', 'center', 'right'] as const
export type TextAlign = (typeof TEXT_ALIGNS)[number]
export const TEXT_VALIGNS = ['top', 'middle', 'bottom'] as const
export type TextValign = (typeof TEXT_VALIGNS)[number]
/** `font` wins over `size`; on a sticky it is the largest its text gets. */
type Lettered = { font?: number; align?: TextAlign; valign?: TextValign }
/** Percent, 10 to 100 in steps of 5. */
type Faded = { opacity?: number }

// A frame saved before frames took a fill has no `color`; it reads as `none`.
export const FRAME_COLORS = ['none', ...STICKY_COLORS] as const
export type FrameData = {
  title: string
  color?: (typeof FRAME_COLORS)[number]
  /** What is inside is not drawn, for anyone. */
  hidden?: boolean
} & Faded &
  Lockable
export type FrameNode = Node<FrameData, 'frame'>

/** Degrees clockwise around the center; absent is 0. */
export type Turned = { rotation?: number }

// `markdown` is `text` with marks (spec 068), shown while the two have the same words.
export type StickyData = {
  text: string
  markdown?: string
  color: StickyColor
  bold?: boolean
  /** A pile: a drag takes a new empty note off it. */
  stack?: boolean
} & Lettered &
  Faded &
  Turned &
  Lockable &
  Grouped
export type StickyNode = Node<StickyData, 'sticky'>

// `none` leaves a shape see-through, `surface` fills it with the card surface.
export const SHAPE_COLORS = ['none', 'surface', ...STICKY_COLORS] as const
export type ShapeData = {
  shape: ShapeKind
  text: string
  markdown?: string
  color: (typeof SHAPE_COLORS)[number]
  stroke?: Stroke
  dash?: boolean
  bold?: boolean
  size?: TextSize
} & Lettered &
  Faded &
  Turned &
  Lockable &
  Grouped
export type ShapeNode = Node<ShapeData, 'shape'>

export type TextData = {
  text: string
  markdown?: string
  bold?: boolean
  size?: TextSize
} & Lettered &
  Faded &
  Turned &
  Lockable &
  Grouped
export type TextNode = Node<TextData, 'text'>

/** `collapsed` shows only the header with the title, or the first line without one. */
export type CodeData = {
  title?: string
  text: string
  language: CodeLanguage
  collapsed?: boolean
  /** Line numbers in the gutter. */
  numbered?: boolean
  /** Marked lines, counted from 1, in order. */
  marked?: number[]
} & Lockable &
  Grouped
export type CodeNode = Node<CodeData, 'code'>

/** `file` is absent while the picture uploads; `w`, `h` and `color` are the picture's own. */
export type ImageData = {
  file?: string
  w: number
  h: number
  color: string
  /** A GIF or animated WebP. */
  moving?: boolean
  /** When the upload started; gone once the file is stored. */
  since?: string
  /** The built-in sticker it is, by emoji code. */
  sticker?: string
} & Turned &
  Lockable &
  Grouped
export type ImageNode = Node<ImageData, 'image'>

export type ModuleData = { kind: string; title?: string; content: unknown } & Lockable
export type ModuleNode = Node<ModuleData, 'module'>

// The free end of an arrow that points somewhere instead of at an element.
export type AnchorNode = Node<Record<string, never>, 'anchor'>

export type TimerRepeat = 'daily' | 'weekdays' | 'weekly'
export type TimerData = {
  note: string
  /** ISO moment; null for a status timer that has not gone off yet. */
  dueAt?: string | null
  snoozedUntil?: string
  repeat?: TimerRepeat
  /** A status timer: goes off when the task leaves `status`; `changedTo` is set when it does. */
  watch?: { key: string; source?: string; status: string; changedTo?: string }
  done?: boolean
}
// A reminder; its parent, when it is not a frame, is the element it is attached to.
export type TimerNode = Node<TimerData, 'timer'>

export type AppNode =
  | TaskCardNode
  | FrameNode
  | StickyNode
  | ShapeNode
  | TextNode
  | CodeNode
  | ImageNode
  | ModuleNode
  | AnchorNode
  | TimerNode
/** Words on an arrow; `at` is a share of the arrow's length from its start, absent is 0.5. */
export type EdgeLabel = {
  text: string
  at?: number
  color?: Exclude<(typeof SHAPE_COLORS)[number], 'none'>
  size?: TextSize
}
export type EdgeData = { label?: EdgeLabel }
export type AppEdge = Edge<EdgeData>

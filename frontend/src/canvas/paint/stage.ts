import type { useStoreApi } from '@xyflow/react'
import type { Application, Container, Graphics, Sprite, WebGLRenderer } from 'pixi.js'
import { createContext } from 'react'
import { flushSync } from 'react-dom'
import { FAR_ZOOM } from '@/canvas/detail'
import { SETTLE_MS, type LiveView } from '@/canvas/live-view'
import { flatten } from '@/canvas/edge-label'
import type { Shifts } from '@/canvas/paint/carry'
import { distance, lifted, lineBox, pieces, type Layer, type Point } from '@/canvas/paint/layers'
import { forgetFonts, paint, takePicture, type Picture } from '@/canvas/paint/picture'
import { spoken } from '@/canvas/paint/spoken'
import { watchContext } from '@/canvas/paint/context-loss'
import { setGaveUp } from '@/canvas/paint/enabled'
import { turnedBounds } from '@/canvas/turn'
import type { AppEdge, AppNode, Turned } from '@/canvas/types'

type Pixi = typeof import('pixi.js')
type Store = ReturnType<typeof useStoreApi<AppNode, AppEdge>>
type Item = {
  id: string
  /** Changes with whatever the element looks like; the picture is of this version. */
  version: object
  taken: object | null
  size: { width: number; height: number } | null
  /** The same to the fraction, for the empty box that takes its place. */
  box: { width: number; height: number } | null
  /** Degrees around its middle. */
  turn: number
  /** Where its reactions hang, outside of its box: the pointer has to find them. */
  spot: { left: number; top: number; width: number; height: number } | null
  /** At this zoom a picture of it would be larger than the GPU takes: HTML while it is so. */
  big: boolean
  live: boolean
  /** What a screen reader hears while it is a picture. */
  said: string
  /** A frame's fill is painted while it is in hand too, apart from the rest of its picture. */
  filled: object | null
  cannot: boolean
  redraw: () => void
  /** HTML only because it lies on something that is. */
  up: boolean
  /**
   * A frame: only its fill is on the canvas, under what lies in it. Its title is outside the box
   * and takes the pointer, so it is HTML, and a picture only while the HTML is skipped.
   */
  floor: boolean
  picture: Picture | null
  view: Container | null
  fill: Graphics | null
  sprite: Sprite | null
  /** An arrow is being drawn up to it, or xyflow lost its arrow dots: they are in the page. */
  reached: boolean
  asked: boolean
  /** How many times in a row the dots were asked for. */
  asks: number
  /** Picked together with others: its outline is on the canvas too. */
  picked: boolean
  ring: Graphics | null
  scale: number
}

/** An arrow as `TurnedEdge` tells it, also while it draws itself in HTML. */
export type ArrowLook = {
  picked: boolean
  source: string
  target: string
  path: string
  color: string
  width: number
  dashes: string | null
  /** Picked or being edited: drawn in HTML. */
  html: boolean
  /** Where its words are; they are HTML. */
  label: Point | null
}
type Arrow = ArrowLook & {
  line: Point[]
  g: Graphics | null
  drawn: string
  up: boolean
  /** Taken or left by a box that React has not been told of. */
  boxed?: boolean
  redraw: () => void
}

// Elements and arrows are drawn in slices of their order, so any overlap comes out right and a
// change makes the GPU's list for one slice anew, not for the board.
const SLICE = 48
// A small picture every element keeps, so nothing comes into view empty or as a grey bar.
const SMALL = 0.5
// How many far ones are read at a time.
const TOGETHER = 24
// With no hand on the board a long frame is not seen, and the rest is ready sooner.
const QUIET_AFTER_MS = 400
const QUIET_MS = 24
// Screens around the visible one that are painted sharp ahead of a swipe.
const AHEAD = 0.5
const STILL_MS = 7
const MOVING_MS = 2
// While the board moves, what comes near is looked for this often, not in each frame.
const LOOK_EVERY_MS = 80
const STAYS: Point = { x: 0, y: 0 }
const MAX_SIDE = 8192
const MAX_AREA = 16e6
// As in index.css: what a search or a vote leaves out.
const DIM = 0.35
const MARKED = /\b(search-hit|in-vote|node-flash)\b/

// One that cannot be measured now is left until it has dots by itself.
const MOST_ASKS = 3
// How near the end of an arrow being drawn comes, in units of the board; xyflow catches it at 20.
const REACH = 60

/** Whether an arrow is being drawn and its loose end is near. */
function isReached(
  { connection, nodeLookup, transform: [tx, ty, zoom] }: ReturnType<Store['getState']>,
  id: string,
) {
  const node = connection.inProgress && nodeLookup.get(id)
  if (!connection.inProgress || !node) return false
  const { x, y } = node.internals.positionAbsolute
  const left = (connection.to.x - tx) / zoom - x
  const top = (connection.to.y - ty) / zoom - y
  const { width = 0, height = 0 } = node.measured
  return left > -REACH && left < width + REACH && top > -REACH && top < height + REACH
}

const tooBig = ({ width, height }: Picture, scale: number) =>
  Math.max(width, height) * scale > MAX_SIDE || width * height * scale * scale > MAX_AREA

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
const known = new Map<string, { color: number; alpha: number }>()
/** PixiJS reads no `oklch`; the browser turns any color into numbers. */
function numeric(color: string) {
  const had = known.get(color)
  if (had !== undefined) return had
  if (!probe) return { color: 0x888888, alpha: 1 }
  probe.clearRect(0, 0, 1, 1)
  probe.fillStyle = color
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data
  const value = { color: (r << 16) | (g << 8) | b, alpha: a / 255 }
  known.set(color, value)
  return value
}

/**
 * Its size as laid out. A box of whole pixels in its place would be a new size to xyflow, which
 * then looks for the arrow dots in it and forgets them. The bit on top: browsers cut the number
 * they give, and drop what is less than 1/64 of a pixel from the one they are given.
 */
function exactly(wrapper: HTMLElement) {
  const { width, height } = getComputedStyle(wrapper)
  return { width: Number.parseFloat(width) + 0.006, height: Number.parseFloat(height) + 0.006 }
}

/** The canvas under the board: pictures of the elements at rest, and the arrows. */
/** xyflow's own, in both themes: its HTML arrowheads do not take the color of the line. */
const ARROWHEAD = 0xb1b1b7

export function createStage(store: Store, live: LiveView) {
  const items = new Map<string, Item>()
  const arrows = new Map<string, Arrow>()
  const readyListeners = new Set<() => void>()
  let pixi: Pixi | null = null
  let app: Application | null = null
  /** Ends what follows the board for the canvas: without one there is nothing to resize or draw. */
  let unfollow = () => {}
  let world: Container
  let slices: Container[] = []
  let stacked = ''
  let rank = new Map<string, number>()
  let hoveredArrow: string | null = null
  const waiting: Item[] = []
  let frame = 0
  let movedAt = -Infinity
  let zoomedAt = -Infinity
  let pointedAt = -Infinity
  let zoom = live.get()[2]
  let hovered: string | null = null
  /** What the pointer is over; while the board moves under it, nothing wakes. */
  let pointed: string | null = null
  let stopped = false
  let failed = false
  let lookedAt = -Infinity
  let misplaced = true
  /** All have to be looked over: the board moved or changed. Otherwise only those that did. */
  let wide = true
  const changedItems = new Set<Item>()
  let bent = false
  let shownFrom = 0
  let skippedAt = -Infinity
  // What a drag holds, children of a frame too, and the arrows tied to it (paint/carry.ts).
  let carried: {
    shifts: Shifts
    boxes: Map<string, HTMLElement>
    /** A copy on its way is see-through, by a class of its element. */
    alphas: Map<string, number>
    /** Others have these picked too, which is HTML. */
    ringed: Set<string>
    marks: HTMLElement[]
  } | null = null
  let carriedOn = false
  let packed: { nodes: AppNode[] | null; now: boolean } = { nodes: null, now: false }
  let packDrawn = false
  const carryListeners = new Set<() => void>()

  /** Under the board's HTML. React may make that anew, and then the canvas goes with the old one. */
  const attach = () => {
    if (!app || app.canvas.isConnected) return
    const board = store.getState().domNode?.querySelector('.react-flow__viewport')
    board?.parentElement?.insertBefore(app.canvas, board)
  }

  const wake = () => {
    if (!frame && app && !stopped) frame = requestAnimationFrame(step)
  }

  /** Far ones that could not be read, until something changes: they do not hold up the rest. */
  const unready = new Set<Item>()

  const wakeAll = () => {
    wide = true
    unready.clear()
    wake()
  }

  const shiftOf = (id: string) => carried?.shifts.get(id) ?? STAYS

  /** Where the element is drawn, also when React does not know yet. */
  const whereIs = (id: string, { x, y }: Point) => {
    const by = shiftOf(id)
    return { x: x + by.x, y: y + by.y }
  }

  const near = (id: string, ring: number) => {
    const { nodeLookup, width, height } = store.getState()
    const node = nodeLookup.get(id)
    if (!node) return false
    const [tx, ty, z] = live.get()
    const at = whereIs(id, node.internals.positionAbsolute)
    const flat = { ...at, width: node.measured.width ?? 0, height: node.measured.height ?? 0 }
    const box = turnedBounds(flat, (node.data as Turned).rotation ?? 0)
    const x = box.x * z + tx
    const y = box.y * z + ty
    const w = box.width * z
    const h = box.height * z
    return (
      x + w >= -ring * width &&
      x <= (1 + ring) * width &&
      y + h >= -ring * height &&
      y <= (1 + ring) * height
    )
  }

  /** The boxes of what is drawn are left out of the page, and the canvas shows frames' titles. */
  let skipped: HTMLElement | null = null
  let focused: HTMLElement | null = null
  /** A box is drawn or elements are in hand: guides and marks beside the elements are HTML. */
  const handsOn = () => carried !== null || store.getState().userSelectionActive

  /** Its box is empty and its picture is the one to see. */
  const onCanvas = (item: Item) =>
    !item.live &&
    !item.up &&
    !item.big &&
    !item.cannot &&
    item.view !== null &&
    item.taken === item.version

  /**
   * While something moves the browser has only what can be seen in HTML to go over: a plan moves
   * on with the board, and the empty boxes of all that is drawn are hidden (index.css).
   */
  const skipHtml = (moving: boolean) => {
    const { domNode, nodeLookup } = store.getState()
    const layer = moving
      ? (domNode?.querySelector<HTMLElement>('.react-flow__viewport') ?? null)
      : null
    if (layer) {
      for (const box of layer.querySelectorAll<HTMLElement>('.react-flow__node')) {
        const id = box.dataset.id ?? ''
        const item = items.get(id)
        const drawn =
          !!item &&
          onCanvas(item) &&
          !MARKED.test(nodeLookup.get(id)?.internals.userNode.className ?? '') &&
          // What others have picked is HTML over the pictures.
          !box.querySelector(':scope > .presence-outline')
        if (drawn !== box.hasAttribute('data-drawn')) box.toggleAttribute('data-drawn', drawn)
      }
      for (const edge of layer.querySelectorAll('.react-flow__edge')) {
        const arrow = arrows.get(edge.getAttribute('data-id') ?? '')
        const drawn = Boolean(arrow?.g && !arrow.html && !arrow.up)
        const svg = edge.parentElement
        if (drawn !== svg?.hasAttribute('data-drawn')) svg?.toggleAttribute('data-drawn', drawn)
      }
    }
    if (skipped === layer) return
    misplaced = true
    if (skipped) {
      skipped.classList.remove('drawn-away')
      if (focused?.isConnected && document.activeElement === document.body)
        focused.focus({ preventScroll: true })
      focused = null
    }
    if (layer) {
      const active = document.activeElement
      focused = active instanceof HTMLElement && layer.contains(active) ? active : null
      layer.classList.add('drawn-away')
    }
    skipped = layer
  }

  /** Nothing wakes under the pointer: the board moves, or is too far to use what an element has. */
  const asleep = () =>
    live.get()[2] <= FAR_ZOOM ||
    (performance.now() - Math.max(movedAt, zoomedAt) < SETTLE_MS && !handsOn())

  const hover = (id: string | null) => {
    if (hovered === id) return
    const was = hovered
    hovered = id
    if (was) items.get(was)?.redraw()
    if (id) items.get(id)?.redraw()
  }

  let wrappers = new Map<string, HTMLElement>()
  const wrapperOf = (id: string) => {
    const known = wrappers.get(id)
    if (known?.isConnected) return known
    const all = store.getState().domNode?.querySelectorAll<HTMLElement>('.react-flow__node') ?? []
    wrappers = new Map([...all].map((box) => [box.dataset.id ?? '', box]))
    return wrappers.get(id)
  }

  /** Shows what is hidden far from the screen (canvas/detail.ts) for as long as it is read. */
  const shownFor = (ids: string[], read: () => void) => {
    const away = ids.flatMap((id) => {
      const wrapper = wrapperOf(id)
      return wrapper?.hasAttribute('data-away') ? [wrapper] : []
    })
    away.forEach((wrapper) => wrapper.removeAttribute('data-away'))
    read()
    away.forEach((wrapper) => wrapper.setAttribute('data-away', ''))
  }

  const drop = (item: Item) => {
    item.sprite?.texture.destroy(true)
    item.view?.destroy({ children: true })
    item.view = item.fill = item.sprite = item.ring = null
    item.scale = 0
  }

  /** The boxes the GPU fills by itself. */
  const dressPlain = (item: Item) => {
    const { picture, view } = item
    if (!pixi || !picture || !view) return
    item.fill?.destroy()
    item.fill = null
    if (!picture.plain.length) return
    item.fill = new pixi.Graphics()
    for (const { x, y, w, h, radius, fill, border, alpha } of picture.plain) {
      if (fill) {
        const paint = numeric(fill)
        item.fill
          .roundRect(x, y, w, h, radius)
          .fill({ color: paint.color, alpha: paint.alpha * alpha })
      }
      if (border) {
        const paint = numeric(border.color)
        const half = border.width / 2
        item.fill
          .roundRect(x + half, y + half, w - border.width, h - border.width, radius)
          .stroke({ width: border.width, color: paint.color, alpha: paint.alpha * alpha })
      }
    }
    view.addChildAt(item.fill, 0)
  }

  const dress = (item: Item, scale: number) => {
    const { picture } = item
    if (!pixi || !picture) return
    if (!item.view) {
      item.view = new pixi.Container()
      stacked = ''
    }
    dressPlain(item)
    const texture = pixi.Texture.from(paint(picture, scale))
    // Now, within this frame's time: left to the first render, a zoom out hands over hundreds at once.
    ;(app?.renderer as WebGLRenderer | undefined)?.texture.initSource(texture.source)
    const old = item.sprite?.texture
    if (item.sprite) item.sprite.texture = texture
    else {
      item.sprite = new pixi.Sprite({ texture, roundPixels: true })
      item.view.addChild(item.sprite)
    }
    item.sprite.position.set(picture.x, picture.y)
    item.sprite.scale.set(1 / scale)
    item.scale = scale
    old?.destroy(true)
  }

  const decoded = new WeakSet<HTMLImageElement>()
  const asked = new WeakSet<HTMLImageElement | Animation>()
  const later = (what: HTMLImageElement | Animation, done: Promise<unknown>) => {
    if (asked.has(what)) return
    asked.add(what)
    void done.then(
      () => {
        if (what instanceof HTMLImageElement) decoded.add(what)
        else asked.delete(what)
        wakeAll()
      },
      // An image that does not load has its element say so, and that is HTML. An animation that
      // was called off is over.
      () => {
        if (what instanceof HTMLImageElement) return
        asked.delete(what)
        wakeAll()
      },
    )
  }

  /** Whether the HTML is there as it will stay: arrived, and with its images. */
  const settled = (wrapper: HTMLElement) => {
    if (wrapper.querySelector('[data-picture=later]')) return false
    const animation = wrapper.getAnimations()[0]
    if (animation) later(animation, animation.finished)
    let ready = !animation
    for (const image of wrapper.querySelectorAll('img')) {
      if (decoded.has(image)) continue
      // Drawn before that, it would be decoded on this thread.
      later(image, image.decode())
      ready = false
    }
    return ready
  }

  const read = (item: Item) => {
    const wrapper = wrapperOf(item.id)
    const node = store.getState().nodeLookup.get(item.id)
    const { width, height } = node?.measured ?? {}
    if (!wrapper || !width || !height) return null
    if (wrapper.hasAttribute('data-away')) return null
    // Laid out anew and not measured yet: xyflow tells of the size next, and that wakes this again.
    if (Math.abs(wrapper.offsetWidth - width) >= 1 || Math.abs(wrapper.offsetHeight - height) >= 1)
      return null
    if (!settled(wrapper)) return null
    const turn = (node?.data as Turned | undefined)?.rotation ?? 0
    // Read upright, and turned on the canvas.
    const root = turn ? wrapper.querySelector<HTMLElement>('[style*="rotate("]') : null
    const transform = root?.style.transform ?? ''
    if (root) root.style.transform = 'none'
    // Its fill is hidden in HTML once it is on the canvas.
    const over = item.floor ? wrapper.querySelector('.over-its-fill') : null
    over?.classList.remove('over-its-fill')
    const picture = takePicture(wrapper, width, height, item.floor)
    over?.classList.add('over-its-fill')
    const hangs = wrapper.querySelector('.reactions')?.getBoundingClientRect()
    const at = wrapper.getBoundingClientRect()
    const k = at.width / width
    const spot = hangs?.width
      ? {
          left: (hangs.left - at.left) / k,
          top: (hangs.top - at.top) / k,
          width: hangs.width / k,
          height: hangs.height / k,
        }
      : null
    if (root) root.style.transform = transform
    const type = store.getState().nodeLookup.get(item.id)?.type
    if (type) item.said = spoken(type, wrapper)
    return { picture, size: { width, height }, box: exactly(wrapper), turn, spot }
  }

  /** From HTML to a picture; the HTML goes once the picture is there. */
  const take = (item: Item) => {
    const found = read(item)
    if (!found) return false
    if (!found.picture) {
      item.cannot = true
      return false
    }
    item.picture = found.picture
    item.size = found.size
    item.box = found.box
    item.turn = found.turn
    item.spot = found.spot
    item.taken = item.filled = item.version
    return true
  }

  /** A frame in hand is HTML but for its fill, which takes a new color or size at once. */
  const refill = (item: Item) => {
    const found = read(item)
    if (!found?.picture || !item.picture) return
    item.picture = { ...item.picture, plain: found.picture.plain }
    item.size = found.size
    item.filled = item.version
    dressPlain(item)
  }

  /** Everything is painted anew: fonts that have come. */
  const again = () => {
    forgetFonts()
    for (const item of items.values()) {
      item.taken = item.filled = null
      item.redraw()
    }
    wakeAll()
  }

  const isHtml = (id: string) => {
    const item = items.get(id)
    if (item) return !item.floor && (item.live || item.cannot || item.big)
    return arrows.get(id)?.html ?? true
  }

  let order: { nodes: AppNode[]; edges: AppEdge[]; lines: number; layers: Layer[] } | null = null
  /** Goes up when an arrow gets another line. */
  let lines = 0

  /** Everything on the board in the order it is seen, the lowest first. */
  const layersNow = () => {
    const { nodeLookup, nodes, edges } = store.getState()
    const same =
      order?.nodes === nodes && order.edges === edges && order.lines === lines && !carried
    if (order && same) {
      // Something only woke or went to sleep: the order and the places are as they were.
      for (const layer of order.layers) layer.html = isHtml(layer.id)
      return order.layers
    }
    const found: { key: number; layer: Layer }[] = []
    const levelOf = (id: string) => {
      const node = nodeLookup.get(id)
      return node?.parentId ? node.internals.z : 0
    }
    edges.forEach((edge, i) => {
      const arrow = arrows.get(edge.id)
      if (!arrow?.line.length) return
      // As xyflow levels an arrow: its own and that of an end inside a frame.
      const z = (edge.zIndex ?? 0) + Math.max(levelOf(edge.source), levelOf(edge.target))
      const layer = {
        id: edge.id,
        box: lineBox(arrow.line),
        line: arrow.line,
        html: isHtml(edge.id),
      }
      found.push({ key: z * 1e5 + i, layer })
    })
    nodes.forEach((node, i) => {
      const at = nodeLookup.get(node.id)
      if (!at || node.hidden) return
      const { x, y } = whereIs(node.id, at.internals.positionAbsolute)
      const flat = { x, y, width: at.measured.width ?? 0, height: at.measured.height ?? 0 }
      const box = turnedBounds(flat, (node.data as Turned).rotation ?? 0)
      found.push({
        key: at.internals.z * 1e5 + 5e4 + i,
        layer: { id: node.id, box, html: isHtml(node.id) },
      })
    })
    const layers = found.sort((a, b) => a.key - b.key).map(({ layer }) => layer)
    order = carried ? null : { nodes, edges, lines, layers }
    return layers
  }

  const viewOf = (id: string) => items.get(id)?.view ?? arrows.get(id)?.g ?? null

  /** On the canvas, turned around its middle. */
  const put = (item: Item, { x, y }: Point) => {
    const { view, turn, size } = item
    if (!view) return
    const [cx, cy] = turn && size ? [size.width / 2, size.height / 2] : [0, 0]
    view.pivot.set(cx, cy)
    view.rotation = (turn * Math.PI) / 180
    view.position.set(x + cx, y + cy)
  }

  /** A search or a vote steps back what is not in it, by classes of the board and the element. */
  const fades = () => {
    const classes = store.getState().domNode?.classList
    const [searching, voting] = [classes?.contains('searching'), classes?.contains('voting')]
    return {
      node: (name = '') =>
        (searching && !name.includes('search-hit')) || (voting && !name.includes('in-vote'))
          ? DIM
          : 1,
      arrow: (name = '') => (searching && !name.includes('search-hit') ? DIM : 1),
    }
  }

  /** Puts everything in its place and order, and decides what has to be HTML. */
  const place = () => {
    if (!pixi) return
    const { nodeLookup, edgeLookup } = store.getState()
    const fade = fades()
    const layers = layersNow()
    const up = lifted(layers)
    rank = new Map(layers.map((layer, i) => [layer.id, i]))
    const changed: (() => void)[] = []
    for (const item of items.values()) {
      if (item.up !== up.has(item.id)) {
        item.up = !item.up
        changed.push(item.redraw)
        const at = nodeLookup.get(item.id)?.internals.positionAbsolute
        // In hand over something that is HTML: its box was left behind.
        if (item.up && at && carried?.shifts.has(item.id)) {
          const { x, y } = whereIs(item.id, at)
          moveBox(item.id, x, y)
        }
      }
      const { view } = item
      if (!view) continue
      const at = nodeLookup.get(item.id)?.internals
      ring(item)
      view.visible = Boolean(at) && !item.up && (item.floor || onCanvas(item))
      // Not left to the next look over the boxes: until then it would be in neither place.
      if (skipped && !onCanvas(item)) wrapperOf(item.id)?.removeAttribute('data-drawn')
      if (item.floor && item.sprite) item.sprite.visible = skipped !== null
      if (!at) continue
      view.alpha = carried?.alphas.get(item.id) ?? fade.node(at.userNode.className)
      put(item, whereIs(item.id, at.positionAbsolute))
    }
    for (const [id, arrow] of arrows) {
      if (arrow.up !== up.has(id)) {
        arrow.up = !arrow.up
        changed.push(arrow.redraw)
      }
      if (!arrow.g) continue
      const seen = arrow.g.visible
      arrow.g.visible = !arrow.html && !arrow.up
      if (skipped && seen && !arrow.g.visible)
        skipped
          .querySelector(`.react-flow__edge[data-id="${CSS.escape(id)}"]`)
          ?.parentElement?.removeAttribute('data-drawn')
      arrow.g.alpha = fade.arrow(edgeLookup.get(id)?.className)
    }
    const order = layers.map((layer) => layer.id).filter(viewOf)
    const key = order.join(' ')
    if (key !== stacked) {
      stacked = key
      for (const slice of slices) {
        slice.removeChildren()
        slice.destroy()
      }
      slices = []
      order.forEach((id, i) => {
        if (i % SLICE === 0) {
          const slice = new pixi!.Container({ isRenderGroup: true })
          slices.push(slice)
          world.addChild(slice)
        }
        const view = viewOf(id)
        if (view) slices[slices.length - 1].addChild(view)
      })
    }
    // In this frame: what goes from the canvas has to be there in HTML.
    if (changed.length) flushSync(() => changed.forEach((redraw) => redraw()))
  }

  const drawArrows = () => {
    if (!pixi) return
    let css: CSSStyleDeclaration | null = null
    for (const arrow of arrows.values()) {
      const { width, dashes, boxed } = arrow
      let { color } = arrow
      const root = store.getState().domNode
      if (boxed !== undefined && root) {
        css ??= getComputedStyle(root)
        color = css.getPropertyValue(boxed ? '--xy-edge-stroke-selected' : '--xy-edge-stroke')
      }
      const key = `${arrow.path} ${color} ${width} ${dashes}`
      if (arrow.drawn === key) continue
      arrow.drawn = key
      if (!arrow.g) {
        arrow.g = new pixi.Graphics()
        stacked = ''
      }
      const { g, line } = arrow
      g.clear()
      g.position.set(0, 0)
      if (line.length < 2) continue
      const ink = numeric(color)
      for (const piece of pieces(line, dashes)) {
        g.moveTo(piece[0].x, piece[0].y)
        for (const { x, y } of piece.slice(1)) g.lineTo(x, y)
        g.stroke({ width, color: ink.color, alpha: ink.alpha, join: 'round' })
      }
      // Turned as the curve arrives: its last control point is the pair before the end.
      const n = arrow.path.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? []
      const [bx, by, x, y] = n.slice(-4)
      const turn = Math.atan2(y - by, x - bx)
      const tip = (dx: number, dy: number) => [
        x + dx * Math.cos(turn) - dy * Math.sin(turn),
        y + dx * Math.sin(turn) + dy * Math.cos(turn),
      ]
      // xyflow's closed arrowhead: 12.5 to 20 units of its own, by the width of the line.
      g.poly([x, y, ...tip(-3.4 * width, -2.7 * width), ...tip(-3.4 * width, 2.7 * width)])
      g.fill(ARROWHEAD)
    }
  }

  /** A picture that is good enough to go in hand instead of the element. */
  const isPicture = (id: string) => {
    const item = items.get(id)
    return Boolean(
      item && item.view && !item.cannot && !item.big && !item.floor && item.taken === item.version,
    )
  }

  /** Several elements are picked: they stay pictures, and only one alone becomes HTML. */
  const several = () => {
    const { nodes } = store.getState()
    if (packed.nodes !== nodes) {
      let picked = 0
      for (const node of nodes) if (node.selected && ++picked > 1) break
      packed = { nodes, now: picked > 1 }
    }
    return packed.now
  }

  /** What was picked before the second one came, or is left after the last but one has gone. */
  const repack = () => {
    packDrawn = several()
    flushSync(() => {
      for (const { id, selected } of store.getState().nodes) if (selected) items.get(id)?.redraw()
      arrows.forEach((arrow) => arrow.picked && arrow.redraw())
    })
    misplaced = true
  }

  /** The hairline of a picked element, as its HTML draws it: around the box, or on its border. */
  const ring = (item: Item) => {
    const { view, size, picture } = item
    if (!pixi || !view || !size) return
    if (!item.picked) {
      item.ring?.destroy()
      item.ring = null
      return
    }
    const root = store.getState().domNode
    if (!root) return
    const ink = getComputedStyle(root).getPropertyValue('--primary')
    // Never thinner than a dot of the screen, which is what the browser does as well.
    const width = Math.max(1, 1 / (live.get()[2] * devicePixelRatio))
    const look = `${ink} ${width} ${size.width} ${size.height}`
    if (item.ring?.label === look) return
    item.ring?.destroy()
    const round = picture?.round ?? 0
    // A card turns its own border blue.
    const card = store.getState().nodeLookup.get(item.id)?.type === 'task_card'
    const out = card ? -width / 2 : width / 2
    const { color, alpha } = numeric(ink)
    item.ring = new pixi.Graphics({ label: look })
      .roundRect(-out, -out, size.width + 2 * out, size.height + 2 * out, round && round + out)
      .stroke({ width, color, alpha })
    view.addChild(item.ring)
  }

  /** Around the selection as a whole. React places these too, so they move by a style of ours. */
  const moveMarks = (marks: HTMLElement[], by: Point | null) =>
    marks.forEach((mark) => (mark.style.translate = by ? `${by.x}px ${by.y}px` : ''))

  const moveBox = (id: string, x: number, y: number) => {
    const box = carried?.boxes.get(id)
    if (box) box.style.transform = `translate(${x}px,${y}px)`
  }

  /** One step of a drag: only what is in hand and its arrows. */
  const moveCarried = () => {
    if (!carried) return
    const { nodeLookup } = store.getState()
    const { shifts, ringed } = carried
    let html = false
    for (const id of shifts.keys()) {
      const node = nodeLookup.get(id)
      if (!node) continue
      const { x, y } = whereIs(id, node.internals.positionAbsolute)
      const item = items.get(id)
      // The box of a picture is empty: it stays behind until the drop.
      if (!item?.picked || item.up || !isPicture(id) || ringed.has(id)) moveBox(id, x, y)
      if (item) put(item, { x, y })
      html ||= !item || (!item.floor && (item.live || item.cannot || item.big || item.up))
    }
    const follow: Arrow[] = []
    for (const arrow of arrows.values()) {
      const from = shifts.get(arrow.source)
      const to = shifts.get(arrow.target)
      if (!from && !to) continue
      const whole = from && to && from.x === to.x && from.y === to.y
      // Carried whole a line keeps its shape, unless others have to be compared with it.
      if (whole && !html && arrow.g && !arrow.html && !arrow.up && !arrow.label)
        arrow.g.position.set(from.x, from.y)
      else follow.push(arrow)
    }
    if (follow.length) flushSync(() => follow.forEach((arrow) => arrow.redraw()))
    moveMarks(carried.marks, shifts.values().next().value ?? null)
    if (html) misplaced = true
    carryListeners.forEach((listener) => listener())
  }

  /** With what is inside the frames in hand, and what hangs on it. */
  const withChildren = (moved: Shifts): Shifts => {
    const all = new Map(moved)
    const { nodeLookup, nodes } = store.getState()
    for (const { id, parentId } of nodes) {
      let up = parentId
      while (up && !moved.has(up)) up = nodeLookup.get(up)?.parentId
      const by = up && moved.get(up)
      if (by && !all.has(id)) all.set(id, by)
    }
    return all
  }

  let looking = 0
  /**
   * An element measured while it has no arrow dots in the page has none to xyflow, and its arrows
   * are not drawn. A new size brings them back (canvas/handles.ts); the rest get them for a moment.
   */
  const giveDots = () => {
    looking = 0
    const { nodeLookup, connectionLookup, updateNodeInternals } = store.getState()
    const bare: Item[] = []
    for (const id of connectionLookup.keys()) {
      const item = items.get(id)
      if (!item) continue
      if (nodeLookup.get(id)?.internals.handleBounds?.source !== null) item.asks = 0
      else if (item.asks++ < MOST_ASKS) bare.push(item)
    }
    if (!bare.length) return
    const show = (asked: boolean) =>
      flushSync(() => {
        for (const item of bare) {
          item.asked = asked
          item.redraw()
        }
      })
    show(true)
    const found = bare.flatMap(({ id }) => {
      const nodeElement = wrapperOf(id) as HTMLDivElement | undefined
      return nodeElement ? [[id, { id, nodeElement, force: true }] as const] : []
    })
    updateNodeInternals(new Map(found))
    show(false)
  }
  const lookForDots = () => {
    looking ||= requestAnimationFrame(giveDots)
  }

  const reach = () => {
    const state = store.getState()
    for (const item of items.values()) {
      const reached = isReached(state, item.id)
      if (item.reached === reached) continue
      item.reached = reached
      item.redraw()
    }
  }

  /** Stops drawing and takes the canvas away; the board goes on in HTML. */
  const end = () => {
    unfollow()
    unfollow = () => {}
    skipHtml(false)
    cancelAnimationFrame(frame)
    frame = 0
    for (const item of items.values()) drop(item)
    for (const arrow of arrows.values()) arrow.g = null
    slices = []
    stacked = ''
    app?.destroy(true, { children: true })
    app = null
  }

  /** PixiJS did not come, has no WebGL here or lost it for good. */
  const fail = () => {
    if (failed || stopped) return
    failed = true
    setGaveUp(true)
    end()
    items.forEach((item) => {
      wrapperOf(item.id)?.removeAttribute('aria-label')
      item.up = false
      item.redraw()
    })
    // Arrows draw themselves again once they hear there is no canvas.
    readyListeners.forEach((listener) => listener())
  }

  const step = () => {
    frame = 0
    if (!app) return
    attach()
    const now = performance.now()
    const moving = now - movedAt < SETTLE_MS
    const zooming = now - zoomedAt < SETTLE_MS
    const carrying = carried !== null
    if (carriedOn) {
      carriedOn = false
      moveCarried()
    }
    if (several() !== packDrawn) repack()
    const until = now + (moving || carrying ? MOVING_MS : STILL_MS)
    const quiet = now - Math.max(movedAt, zoomedAt, pointedAt) > QUIET_AFTER_MS
    let more = false
    const [x, y, z] = live.get()
    const look = (!moving && !carrying) || now - lookedAt > LOOK_EVERY_MS
    const busy = moving || zooming || handsOn()
    // An element that only woke under the pointer would keep the HTML in the way.
    const rests = asleep() ? null : pointed
    if (rests !== hovered) flushSync(() => hover(rests))
    if (busy ? now - skippedAt > LOOK_EVERY_MS : skipped) {
      skippedAt = now
      skipHtml(busy)
    }
    if (!zooming && look) {
      lookedAt = now
      const sharp = z * devicePixelRatio
      const due = wide ? [...items.values()] : [...changedItems]
      const seen: Item[] = []
      const ahead: Item[] = []
      const rest: Item[] = []
      for (const item of due)
        if (!item.cannot && !item.live)
          (near(item.id, 0) ? seen : near(item.id, AHEAD) ? ahead : rest).push(item)
      const visit = (item: Item, scale: number) => {
        const fresh = item.taken !== item.version
        // Reading the HTML while the board moves would lay it out in every frame.
        if (fresh && (moving || carrying)) return
        if (fresh && !take(item)) {
          unready.add(item)
          return
        }
        const fits = (at: number) => item.floor || !item.picture || !tooBig(item.picture, at)
        // Out of view its small picture does; one with no room even for that is HTML for good.
        if (!fits(SMALL)) {
          item.cannot = true
          waiting.push(item)
          return
        }
        const big = !fits(scale)
        const size = big ? SMALL : scale
        if (fresh || (item.scale !== size && !(size === SMALL && item.scale > SMALL)))
          dress(item, size)
        if (fresh || big !== item.big) {
          waiting.push(item)
          misplaced = true
        }
        item.big = big
      }
      const run = (list: Item[], scale: number, end = until) => {
        for (const item of list) {
          if (performance.now() > end) {
            more = true
            return
          }
          visit(item, scale)
        }
      }
      for (const item of due)
        if (item.floor && item.live && item.view && item.filled !== item.version) refill(item)
      run(seen, sharp)
      const seenDone = !more
      if (!more) run(ahead, sharp)
      if (!more && !moving && !carrying) {
        // Together: each one shown by itself is a layout of the page.
        const next = rest
          .filter((item) => item.taken !== item.version && !unready.has(item))
          .slice(0, TOGETHER)
        shownFor(
          next.map((item) => item.id),
          () => run(next, SMALL, quiet ? now + QUIET_MS : until),
        )
        if (next.length === TOGETHER) more = true
        else run(rest, SMALL)
        // Sharp pictures of what is far away go, the small ones stay.
        for (const item of rest) {
          if (more || performance.now() > until) break
          if (item.scale > SMALL && !near(item.id, 2)) dress(item, SMALL)
        }
      }
      // All in view at once: half of them in HTML would lie over the other half.
      if (waiting.length && seenDone) {
        const done = waiting.splice(0)
        flushSync(() => done.forEach((item) => item.redraw()))
      }
      if (wide) {
        for (const { id, view } of items.values()) if (view) view.renderable = near(id, 1.5)
        misplaced = true
      }
      if (!more) {
        wide = false
        changedItems.clear()
        // Not ready to be read yet: looked at again with whatever comes next.
        for (const item of due)
          if (item.taken !== item.version && !item.live && !item.cannot) changedItems.add(item)
      }
    } else more = true
    // Lines that follow what is in hand change nothing else.
    if (bent && !misplaced) drawArrows()
    bent = false
    if (misplaced) {
      misplaced = false
      drawArrows()
      place()
    }
    if (zooming && z < shownFrom) {
      // Zooming out brings in what was too far to draw.
      shownFrom = 0
      for (const { view } of items.values()) if (view) view.renderable = true
    } else if (!zooming) shownFrom = z
    const r = devicePixelRatio
    world.position.set(Math.round(x * r) / r, Math.round(y * r) / r)
    world.scale.set(z)
    app.render()
    if (more || moving || skipped) wake()
  }

  setGaveUp(false)
  return {
    async start() {
      const { width, height } = store.getState()
      const stopArrows = store.subscribe((now, was) => {
        if (now.connection !== was.connection) reach()
        // xyflow tells of a measured element by a change of nothing.
        else if (now.edges !== was.edges || (now.nodes === was.nodes && now.width === was.width))
          lookForDots()
      })
      const stopDots = () => {
        stopArrows()
        cancelAnimationFrame(looking)
      }
      unfollow = stopDots
      lookForDots()
      pixi = await import('pixi.js')
      const made = new pixi.Application()
      await made.init({
        preference: 'webgl',
        autoStart: false,
        // Pictures out of view would be taken off the GPU, and all come back at once.
        gcActive: false,
        antialias: true,
        // The pointer belongs to the HTML; PixiJS would look for what is under it on each move.
        eventFeatures: { move: false, globalMove: false, click: false, wheel: false },
        backgroundAlpha: 0,
        resolution: devicePixelRatio,
        autoDensity: true,
        width,
        height,
      })
      if (stopped) {
        made.destroy(true)
        return
      }
      // Where WebGL 2 does not start, PixiJS takes WebGL 1 or a plain canvas; HTML is faster.
      if ((made.renderer as WebGLRenderer).context?.webGLVersion !== 2) {
        made.destroy(true)
        throw new Error('no WebGL 2')
      }
      app = made
      made.canvas.className = 'board-paint'
      attach()
      const stopWatching = watchContext(made.canvas, {
        back: wakeAll,
        gone: () => {
          console.error('The board is drawn in HTML: the graphics context was lost')
          fail()
        },
      })
      world = new pixi.Container({ isRenderGroup: true })
      made.stage.addChild(world)
      const stopLive = live.subscribe(() => {
        const next = live.get()[2]
        if (next === zoom) movedAt = performance.now()
        else zoomedAt = performance.now()
        zoom = next
        wakeAll()
      })
      const stopStore = store.subscribe((now, was) => {
        if (now.width !== was.width || now.height !== was.height)
          made.renderer.resize(now.width, now.height)
        else if (
          now.nodes === was.nodes &&
          now.edges === was.edges &&
          now.transform === was.transform
        )
          return
        if (now.nodes !== was.nodes || now.edges !== was.edges) misplaced = true
        wakeAll()
      })
      // The board may have changed its size while PixiJS was loading.
      const now = store.getState()
      if (now.width !== width || now.height !== height) made.renderer.resize(now.width, now.height)
      document.fonts.addEventListener('loadingdone', again)
      unfollow = () => {
        stopDots()
        stopWatching()
        stopLive()
        stopStore()
        document.fonts.removeEventListener('loadingdone', again)
      }
      readyListeners.forEach((listener) => listener())
      wakeAll()
    },
    fail,
    failed: () => failed,
    stop() {
      stopped = true
      end()
    },
    ready: () => app !== null,
    /** Called as the canvas comes, and as it goes for good. */
    whenReady(listener: () => void) {
      readyListeners.add(listener)
      return () => void readyListeners.delete(listener)
    },

    /** The element as React sees it: in HTML, or as an empty box over its picture. */
    see(id: string, version: object, live: boolean, picked = false) {
      const item = items.get(id)
      if (!item) return { empty: false, size: null, spot: null, current: true, up: false }
      if (item.version !== version) {
        item.version = version
        item.cannot = false
        unready.delete(item)
      }
      if (item.live !== live || item.taken !== version || item.picked !== picked) {
        item.live = live
        changedItems.add(item)
        item.picked = picked
        misplaced = true
        wake()
      }
      const empty =
        !live &&
        !item.up &&
        !item.cannot &&
        !item.big &&
        item.taken === version &&
        item.view !== null
      return {
        empty,
        size: item.box,
        spot: item.spot,
        current: item.taken === version || item.cannot,
        up: item.up,
      }
    },
    /**
     * A screen reader hears the text inside; an empty box needs it as a name. Gives back what takes
     * the name off: the text in HTML may change.
     */
    name(id: string) {
      const wrapper = wrapperOf(id)
      wrapper?.setAttribute('aria-label', items.get(id)?.said ?? '')
      return () => wrapper?.removeAttribute('aria-label')
    },
    watch(id: string, floor: boolean, redraw: () => void) {
      const known = items.get(id)
      if (known) known.redraw = redraw
      else
        items.set(id, {
          id,
          version: {},
          taken: null,
          size: null,
          box: null,
          turn: 0,
          spot: null,
          big: false,
          live: false,
          said: '',
          filled: null,
          cannot: false,
          redraw,
          up: false,
          floor,
          picture: null,
          view: null,
          fill: null,
          sprite: null,
          reached: false,
          asked: false,
          asks: 0,
          picked: false,
          ring: null,
          scale: 0,
        })
      wakeAll()
      return () => {
        const item = items.get(id)
        if (item) {
          drop(item)
          changedItems.delete(item)
          unready.delete(item)
        }
        items.delete(id)
        wakeAll()
      }
    },
    hover(id: string | null) {
      pointed = id
      pointedAt = performance.now()
      if (!asleep()) hover(id)
    },
    /** An element has become what it should look like; with `id`, also one that was no picture. */
    retry(id?: string) {
      const item = id === undefined ? undefined : items.get(id)
      if (item?.cannot) {
        item.cannot = false
        item.taken = null
        misplaced = true
      }
      wakeAll()
    },
    isHovered: (id: string) => hovered === id,
    /** Whether its arrow dots have to be in the page, and be seen. */
    dotsOf(id: string) {
      const item = items.get(id)
      return item?.reached ? 'seen' : item?.asked ? 'hidden' : null
    },

    shiftOf,
    several,
    /** Marks what a box takes or leaves; false when it is HTML now. */
    box(id: string, picked: boolean) {
      const item = items.get(id)
      if (!item || item.live || item.up || !isPicture(id)) return false
      item.picked = picked
      misplaced = true
      wake()
      return true
    },
    boxArrow(id: string, picked: boolean) {
      const arrow = arrows.get(id)
      if (!arrow?.g || arrow.html || arrow.up) return false
      arrow.boxed = picked
      misplaced = true
      wake()
      return true
    },
    /** After each step of a drag that React is not told of. */
    onCarry(listener: () => void) {
      carryListeners.add(listener)
      return () => void carryListeners.delete(listener)
    },
    /** What is in hand is drawn off its place by this much; an empty map gives it back. */
    carry(moved: Shifts) {
      if (moved.size) {
        const shifts = withChildren(moved)
        if (carried) carried = { ...carried, shifts }
        else {
          const boxes = new Map<string, HTMLElement>()
          const found = new Map(
            [
              ...(store.getState().domNode?.querySelectorAll<HTMLElement>('.react-flow__node') ??
                []),
            ].map((box) => [box.dataset.id ?? '', box]),
          )
          for (const id of shifts.keys()) {
            const box = found.get(id)
            if (box) boxes.set(id, box)
          }
          const marks = [
            ...(store
              .getState()
              .domNode?.querySelectorAll<HTMLElement>(
                '.react-flow__nodesselection-rect, [data-carried]',
              ) ?? []),
          ]
          const ringed = new Set(
            [...boxes]
              .filter(([, box]) => box.querySelector('.presence-outline'))
              .map(([id]) => id),
          )
          const alphas = new Map<string, number>()
          for (const [id, box] of boxes)
            if (isPicture(id)) alphas.set(id, Number(getComputedStyle(box).opacity))
          carried = { shifts, boxes, marks, ringed, alphas }
          misplaced = true
        }
        carriedOn = true
        wake()
        return
      }
      if (!carried) return
      const { shifts, boxes, marks } = carried
      carried = null
      carriedOn = false
      moveMarks(marks, null)
      // React is told in this same task and sets only what differs from what it set last.
      queueMicrotask(() => {
        const { nodeLookup } = store.getState()
        for (const [id, box] of boxes) {
          const at = nodeLookup.get(id)?.internals.positionAbsolute
          if (at) box.style.transform = `translate(${at.x}px,${at.y}px)`
        }
      })
      for (const arrow of arrows.values()) {
        arrow.g?.position.set(0, 0)
        if (shifts.has(arrow.source) || shifts.has(arrow.target)) arrow.redraw()
      }
      misplaced = true
      wakeAll()
    },

    arrow(id: string, look: ArrowLook, redraw: () => void) {
      const had = arrows.get(id)
      const line = had?.path === look.path ? had.line : flatten(look.path).points
      if (line !== had?.line) lines++
      if (had) Object.assign(had, look, { line, redraw, boxed: undefined })
      else arrows.set(id, { ...look, line, redraw, g: null, drawn: '', up: false })
      if (had?.g && carried && !look.html) bent = true
      else misplaced = true
      wake()
    },
    dropArrow(id: string) {
      arrows.get(id)?.g?.destroy()
      arrows.delete(id)
      lines++
      misplaced = true
      stacked = ''
      wake()
    },
    isArrowUp: (id: string) => arrows.get(id)?.up ?? false,
    isArrowHovered: (id: string) => hoveredArrow === id,
    /** The highest arrow within `reach` of a point of the board, if it is above that element. */
    arrowAt(point: Point, reach: number, element?: string) {
      let found: string | null = null
      let best = element ? (rank.get(element) ?? Infinity) : -1
      for (const [id, { line, html }] of arrows) {
        if (html || line.length < 2) continue
        const { x, y, width, height } = lineBox(line)
        if (point.x < x - reach || point.x > x + width + reach) continue
        if (point.y < y - reach || point.y > y + height + reach) continue
        const level = rank.get(id) ?? -1
        if (level <= best || distance(line, point) > reach) continue
        found = id
        best = level
      }
      return found
    },
    hoverArrow(id: string | null) {
      pointedAt = performance.now()
      if (hoveredArrow === id) return
      const was = hoveredArrow
      hoveredArrow = id
      if (was) arrows.get(was)?.redraw()
      if (id) arrows.get(id)?.redraw()
    },
    stats: () => ({
      items: items.size,
      painted: [...items.values()].filter((i) => i.view && i.taken === i.version).length,
      html: [...items.values()].filter((i) => i.cannot).length,
      up: [...items.values(), ...arrows.values()].filter((i) => i.up).length,
      arrows: arrows.size,
      drawnArrows: [...arrows.values()].filter((i) => i.g?.visible).length,
      megabytes: Math.round(
        [...items.values()].reduce(
          (sum, { sprite }) =>
            sum +
            (sprite ? sprite.texture.source.pixelWidth * sprite.texture.source.pixelHeight : 0),
          0,
        ) * 4e-6,
      ),
      idle: frame === 0,
    }),
  }
}

export type Stage = ReturnType<typeof createStage>
export const StageContext = createContext<Stage | null>(null)

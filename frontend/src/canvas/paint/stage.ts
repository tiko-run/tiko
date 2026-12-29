import type { useStoreApi } from '@xyflow/react'
import type { Application, Container, Graphics, Sprite, Texture } from 'pixi.js'
import { createContext } from 'react'
import { flushSync } from 'react-dom'
import { SETTLE_MS, type LiveView } from '@/canvas/live-view'
import { MARGIN, paint, takePicture, type Picture } from '@/canvas/paint/picture'
import type { AppEdge, AppNode } from '@/canvas/types'

type Pixi = typeof import('pixi.js')
type Store = ReturnType<typeof useStoreApi<AppNode, AppEdge>>
type Item = {
  id: string
  /** Changes with whatever the element looks like; the picture is of this version. */
  version: object
  taken: object | null
  size: { width: number; height: number } | null
  live: boolean
  cannot: boolean
  redraw: () => void
  picture: Picture | null
  sprite: Sprite | null
  scale: number
  at: unknown
}
type Arrow = {
  path: string
  color: string
  head: string
  width: number
  g: Graphics | null
  drawn: string
}

// A small picture every element keeps, so nothing comes into view empty or as a grey bar.
const SMALL = 0.5
// Screens around the visible one that are painted sharp ahead of a swipe.
const AHEAD = 0.5
const STILL_MS = 7
const MOVING_MS = 2
// While the board moves, what comes near is looked for this often, not in each frame.
const LOOK_EVERY_MS = 80

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
const known = new Map<string, number>()
/** PixiJS reads no `oklch`; the browser turns any color into numbers. */
function numeric(color: string) {
  const had = known.get(color)
  if (had !== undefined) return had
  if (!probe) return 0x888888
  probe.fillStyle = color
  probe.fillRect(0, 0, 1, 1)
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data
  const value = (r << 16) | (g << 8) | b
  known.set(color, value)
  return value
}

/** The canvas under the board: pictures of the elements at rest, and the arrows. */
export function createStage(store: Store, live: LiveView) {
  const items = new Map<string, Item>()
  const arrows = new Map<string, Arrow>()
  const readyListeners = new Set<() => void>()
  let pixi: Pixi | null = null
  let app: Application | null = null
  let world: Container
  let arrowLayer: Container
  let nodeLayer: Container
  let frame = 0
  let movedAt = -Infinity
  let zoomedAt = -Infinity
  let zoom = live.get()[2]
  let hovered: string | null = null
  let stopped = false
  let ordered: unknown = null
  let lookedAt = -Infinity
  let misplaced = true
  let shownFrom = 0
  let skippedAt = -Infinity

  /** Under the board's HTML. React may make that anew, and then the canvas goes with the old one. */
  const attach = () => {
    if (!app || app.canvas.isConnected) return
    const board = store.getState().domNode?.querySelector('.react-flow__viewport')
    board?.parentElement?.insertBefore(app.canvas, board)
  }

  const wake = () => {
    if (!frame && app && !stopped) frame = requestAnimationFrame(step)
  }

  const near = (id: string, ring: number) => {
    const { nodeLookup, width, height } = store.getState()
    const node = nodeLookup.get(id)
    if (!node) return false
    const [tx, ty, z] = live.get()
    const x = node.internals.positionAbsolute.x * z + tx
    const y = node.internals.positionAbsolute.y * z + ty
    const w = (node.measured.width ?? 0) * z
    const h = (node.measured.height ?? 0) * z
    return (
      x + w >= -ring * width &&
      x <= (1 + ring) * width &&
      y + h >= -ring * height &&
      y <= (1 + ring) * height
    )
  }

  let skipped: HTMLElement | null = null
  /** In motion the browser skips the HTML layer, unless something in it can be seen. */
  const skipHtml = (moving: boolean) => {
    const { domNode, nodes, edges } = store.getState()
    const layer = domNode?.querySelector<HTMLElement>('.react-flow__viewport')
    const skip =
      moving &&
      !!layer &&
      arrows.size === edges.length &&
      !layer.contains(document.activeElement) &&
      !nodes.some((node) => {
        const item = items.get(node.id)
        const empty = item && !item.live && item.sprite && item.taken === item.version
        return !empty && near(node.id, 0.5)
      })
    if (skipped && (!skip || skipped !== layer)) {
      skipped.style.contentVisibility = ''
      skipped = null
    }
    if (skip && !skipped) {
      layer.style.contentVisibility = 'hidden'
      skipped = layer
    }
  }

  const wrapperOf = (id: string) =>
    store
      .getState()
      .domNode?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`)

  const drop = (item: Item) => {
    item.sprite?.destroy({ texture: true, textureSource: true })
    item.sprite = null
    item.scale = 0
  }

  const dress = (item: Item, scale: number) => {
    if (!pixi || !item.picture) return
    const texture: Texture = pixi.Texture.from(paint(item.picture, scale))
    const old = item.sprite?.texture
    if (item.sprite) item.sprite.texture = texture
    else {
      item.sprite = new pixi.Sprite({ texture, roundPixels: true })
      nodeLayer.addChild(item.sprite)
      ordered = null
    }
    item.sprite.scale.set(1 / scale)
    item.scale = scale
    item.at = null
    old?.destroy(true)
  }

  /** From HTML to a picture; the HTML goes once the picture is there. */
  const take = (item: Item) => {
    const wrapper = wrapperOf(item.id)
    const node = store.getState().nodeLookup.get(item.id)
    const { width, height } = node?.measured ?? {}
    if (!wrapper || !width || !height) return false
    const picture = takePicture(wrapper, width, height)
    if (!picture) {
      item.cannot = true
      return false
    }
    item.picture = picture
    item.size = { width, height }
    item.taken = item.version
    return true
  }

  const place = () => {
    const { nodeLookup, nodes } = store.getState()
    for (const item of items.values()) {
      const { sprite } = item
      if (!sprite) continue
      const at = nodeLookup.get(item.id)?.internals
      sprite.visible = Boolean(at) && !item.live && item.taken === item.version
      if (!at || item.at === at.positionAbsolute) continue
      item.at = at.positionAbsolute
      sprite.position.set(at.positionAbsolute.x - MARGIN, at.positionAbsolute.y - MARGIN)
    }
    if (ordered !== nodes) {
      ordered = nodes
      const order = new Map(
        nodes.map((n, i) => [n.id, (nodeLookup.get(n.id)?.internals.z ?? 0) * 1e5 + i]),
      )
      const byLayer = [...items.values()]
        .filter((item) => item.sprite)
        .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
      let moved = false
      byLayer.forEach((item, i) => {
        if (nodeLayer.children[i] !== item.sprite) moved = true
      })
      if (moved) {
        nodeLayer.removeChildren()
        for (const item of byLayer) if (item.sprite) nodeLayer.addChild(item.sprite)
      }
    }
  }

  const drawArrows = () => {
    if (!pixi) return
    for (const arrow of arrows.values()) {
      const key = `${arrow.path} ${arrow.color} ${arrow.head} ${arrow.width}`
      if (arrow.drawn === key) continue
      arrow.drawn = key
      const n = arrow.path.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? []
      if (!arrow.g) {
        arrow.g = new pixi.Graphics()
        arrowLayer.addChild(arrow.g)
      }
      arrow.g.clear()
      if (n.length < 8) continue
      const [x1, y1, ax, ay, bx, by, x, y] = n
      const turn = Math.atan2(y - by, x - bx)
      const tip = (dx: number, dy: number) => [
        x + dx * Math.cos(turn) - dy * Math.sin(turn),
        y + dx * Math.sin(turn) + dy * Math.cos(turn),
      ]
      arrow.g
        .moveTo(x1, y1)
        .bezierCurveTo(ax, ay, bx, by, x, y)
        .stroke({ width: arrow.width, color: numeric(arrow.color) })
        // xyflow's closed arrowhead: 12.5 to 20 units of its own, by the width of the line.
        .poly([
          x,
          y,
          ...tip(-3.4 * arrow.width, -2.7 * arrow.width),
          ...tip(-3.4 * arrow.width, 2.7 * arrow.width),
        ])
        .fill(numeric(arrow.head))
    }
  }

  const step = () => {
    frame = 0
    if (!app) return
    attach()
    const now = performance.now()
    const moving = now - movedAt < SETTLE_MS
    const zooming = now - zoomedAt < SETTLE_MS
    const until = now + (moving ? MOVING_MS : STILL_MS)
    let more = false
    const [x, y, z] = live.get()
    const look = !moving || now - lookedAt > LOOK_EVERY_MS
    if (moving || zooming ? now - skippedAt > LOOK_EVERY_MS : skipped) {
      skippedAt = now
      skipHtml(moving || zooming)
    }
    if (!zooming && look) {
      lookedAt = now
      const sharp = z * devicePixelRatio
      const due = [...items.values()].filter((i) => !i.cannot && !i.live)
      const seen: Item[] = []
      const ahead: Item[] = []
      const rest: Item[] = []
      for (const item of due)
        (near(item.id, 0) ? seen : near(item.id, AHEAD) ? ahead : rest).push(item)
      const taken: Item[] = []
      const visit = (item: Item, scale: number) => {
        if (item.taken !== item.version) {
          // Reading the HTML while the board moves would lay it out in every frame.
          if (moving || !take(item)) return
          dress(item, scale)
          taken.push(item)
        } else if (item.scale !== scale && !(scale === SMALL && item.scale > SMALL))
          dress(item, scale)
      }
      const run = (list: Item[], scale: number) => {
        for (const item of list) {
          if (performance.now() > until) {
            more = true
            return
          }
          visit(item, scale)
        }
      }
      run(seen, sharp)
      if (!more) run(ahead, sharp)
      if (!more && !moving) {
        run(rest, SMALL)
        // Sharp pictures of what is far away go, the small ones stay.
        for (const item of rest) {
          if (more || performance.now() > until) break
          if (item.scale > SMALL && !near(item.id, 2)) dress(item, SMALL)
        }
      }
      if (taken.length) flushSync(() => taken.forEach((item) => item.redraw()))
      for (const { id, sprite } of items.values()) if (sprite) sprite.renderable = near(id, 1.5)
      misplaced = true
    } else more = true
    if (misplaced) {
      misplaced = false
      drawArrows()
      place()
    }
    if (zooming && z < shownFrom) {
      // Zooming out brings in what was too far to draw.
      shownFrom = 0
      for (const { sprite } of items.values()) if (sprite) sprite.renderable = true
    } else if (!zooming) shownFrom = z
    const r = devicePixelRatio
    world.position.set(Math.round(x * r) / r, Math.round(y * r) / r)
    world.scale.set(z)
    app.render()
    if (more || moving || skipped) wake()
  }

  return {
    async start() {
      const { width, height } = store.getState()
      pixi = await import('pixi.js')
      const made = new pixi.Application()
      await made.init({
        preference: 'webgl',
        autoStart: false,
        antialias: true,
        backgroundAlpha: 0,
        resolution: devicePixelRatio,
        autoDensity: true,
        width,
        height,
      })
      if (stopped) {
        made.destroy(true)
        return () => {}
      }
      app = made
      made.canvas.className = 'board-paint'
      attach()
      world = new pixi.Container({ isRenderGroup: true })
      arrowLayer = new pixi.Container({ isRenderGroup: true })
      nodeLayer = new pixi.Container({ isRenderGroup: true })
      world.addChild(arrowLayer, nodeLayer)
      made.stage.addChild(world)
      const stopLive = live.subscribe(() => {
        const next = live.get()[2]
        if (next === zoom) movedAt = performance.now()
        else zoomedAt = performance.now()
        zoom = next
        wake()
      })
      const stopStore = store.subscribe((now, was) => {
        if (now.width !== was.width || now.height !== was.height)
          made.renderer.resize(now.width, now.height)
        else if (now.nodes === was.nodes && now.transform === was.transform) return
        if (now.nodes !== was.nodes) misplaced = true
        wake()
      })
      readyListeners.forEach((listener) => listener())
      wake()
      return () => {
        stopLive()
        stopStore()
      }
    },
    stop() {
      stopped = true
      skipHtml(false)
      cancelAnimationFrame(frame)
      for (const item of items.values()) drop(item)
      app?.destroy(true, { children: true })
      app = null
    },
    ready: () => app !== null,
    whenReady(listener: () => void) {
      readyListeners.add(listener)
      return () => void readyListeners.delete(listener)
    },

    /** The element as React sees it: in HTML, or as an empty box over its picture. */
    see(id: string, version: object, live: boolean): { empty: boolean; size: Item['size'] } {
      const item = items.get(id)
      if (!item) return { empty: false, size: null }
      if (item.version !== version) {
        item.version = version
        item.cannot = false
      }
      if (item.live !== live || item.taken !== version) {
        item.live = live
        misplaced = true
        wake()
      }
      return { empty: !live && item.taken === version && item.sprite !== null, size: item.size }
    },
    watch(id: string, redraw: () => void) {
      const known = items.get(id)
      if (known) known.redraw = redraw
      else
        items.set(id, {
          id,
          version: {},
          taken: null,
          size: null,
          live: false,
          cannot: false,
          redraw,
          picture: null,
          sprite: null,
          scale: 0,
          at: null,
        })
      wake()
      return () => {
        const item = items.get(id)
        if (item) drop(item)
        items.delete(id)
        wake()
      }
    },
    hover(id: string | null) {
      if (hovered === id) return
      const was = hovered
      hovered = id
      if (was) items.get(was)?.redraw()
      if (id) items.get(id)?.redraw()
    },
    isHovered: (id: string) => hovered === id,

    arrow(id: string, path: string, color: string, head: string, width: number) {
      const had = arrows.get(id)
      if (had) Object.assign(had, { path, color, head, width })
      else arrows.set(id, { path, color, head, width, g: null, drawn: '' })
      misplaced = true
      wake()
    },
    dropArrow(id: string) {
      arrows.get(id)?.g?.destroy()
      arrows.delete(id)
      wake()
    },
    /** Everything is painted anew: another theme, fonts that have come. */
    again() {
      for (const item of items.values()) {
        item.taken = null
        item.redraw()
      }
      wake()
    },
    stats: () => ({
      items: items.size,
      painted: [...items.values()].filter((i) => i.sprite && i.taken === i.version).length,
      html: [...items.values()].filter((i) => i.cannot).length,
      arrows: arrows.size,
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

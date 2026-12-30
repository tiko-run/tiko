/**
 * A picture of an element taken from its own HTML: the browser has laid it out already, so
 * what is read here is where each box, icon and piece of a line is, and how it looks.
 */
type Look = { color: string; alpha: number }
type Step =
  | {
      kind: 'box'
      x: number
      y: number
      w: number
      h: number
      radius: number
      fill: string | null
      border: { width: number; color: string } | null
      alpha: number
    }
  | ({ kind: 'text'; text: string; x: number; y: number; w: number; h: number } & Look & {
        font: string
        dir: CanvasDirection
        line: 'under' | 'through' | null
        spacing: string
      })
  | ({ kind: 'dot'; x: number; y: number; r: number } & Look)
  | {
      kind: 'path'
      path: Path2D
      matrix: DOMMatrix
      fill: string | null
      stroke: string | null
      width: number
      cap: CanvasLineCap
      join: CanvasLineJoin
      dash: number[]
      alpha: number
    }
  | { kind: 'clip'; x: number; y: number; w: number; h: number; radius: number }
  | { kind: 'unclip' }

// Room for a border's half or the outline of a shape.
const MARGIN = 4

export type Picture = {
  steps: Step[]
  /** What the picture covers, from the element's corner: a frame's title is above its box. */
  x: number
  y: number
  width: number
  height: number
  /** Boxes too big for a picture, such as a frame's: the GPU fills them by itself. */
  plain: Extract<Step, { kind: 'box' }>[]
}

const BIG = 400_000

const CLEAR = /^(transparent|rgba\(0, 0, 0, 0\)|none)$/
const px = (value: string) => Number.parseFloat(value) || 0
const words = new Intl.Segmenter(undefined, { granularity: 'word' })
const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function geometry(el: SVGElement): Path2D | null {
  const n = (name: string) => px(el.getAttribute(name) ?? '0')
  const path = new Path2D()
  switch (el.tagName) {
    case 'path':
      return new Path2D(el.getAttribute('d') ?? '')
    case 'circle':
      path.arc(n('cx'), n('cy'), n('r'), 0, Math.PI * 2)
      return path
    case 'ellipse':
      path.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, Math.PI * 2)
      return path
    case 'line':
      path.moveTo(n('x1'), n('y1'))
      path.lineTo(n('x2'), n('y2'))
      return path
    case 'rect':
      path.roundRect(n('x'), n('y'), n('width'), n('height'), n('rx') || n('ry'))
      return path
    case 'polyline':
    case 'polygon': {
      const points = (el.getAttribute('points') ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number)
      for (let i = 0; i < points.length; i += 2) path.lineTo(points[i], points[i + 1])
      if (el.tagName === 'polygon') path.closePath()
      return path
    }
  }
  return null
}

/** Null when something in the element cannot be read this way: it stays HTML. */
export function takePicture(
  root: HTMLElement,
  width: number,
  height: number,
  /** The first box is drawn by itself whatever its size. */
  floor = false,
): Picture | null {
  if (root.querySelector('img, video, canvas, iframe, input, textarea')) return null
  const at = root.getBoundingClientRect()
  if (!at.width || !at.height) return null
  // The board's zoom is in every rectangle the browser gives.
  const k = at.width / width
  const steps: Step[] = []
  const range = document.createRange()

  const readText = (node: Text, style: CSSStyleDeclaration, alpha: number) => {
    const parent = node.parentElement
    if (!parent || !node.data.trim()) return
    const line = parent.closest('.line-through, s')
      ? 'through'
      : style.textDecorationLine.includes('underline')
        ? 'under'
        : null
    const look = {
      color: style.color,
      alpha,
      font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
      dir: style.direction as CanvasDirection,
      line: line as 'under' | 'through' | null,
      spacing: style.letterSpacing === 'normal' ? '0px' : style.letterSpacing,
    }
    const upper = style.textTransform === 'uppercase'
    const collapses = !/^(pre$|pre-wrap|break-spaces)/.test(style.whiteSpace)
    let run: Extract<Step, { kind: 'text' }> | null = null
    const add = (from: number, to: number) => {
      range.setStart(node, from)
      range.setEnd(node, to)
      const rects = [...range.getClientRects()]
      if (!rects.length) return
      let text = node.data.slice(from, to)
      if (collapses && !text.trim()) {
        // The browser gives a width to the one space it keeps of a run.
        if (!rects.some((r) => r.width > 0)) return
        text = ' '
      }
      const cut = rects.some((r) => Math.abs(r.top - rects[0].top) > 1)
      if (cut && to - from > 1) {
        // A word over two lines goes letter by letter; anything else stays whole, as scripts join.
        const parts = [...letters.segment(text)]
        if (parts.length > 1) {
          for (const p of parts) add(from + p.index, from + p.index + p.segment.length)
          return
        }
      }
      const r = rects[0]
      const [x, y, w, h] = [(r.left - at.left) / k, (r.top - at.top) / k, r.width / k, r.height / k]
      if (run && Math.abs(run.y - y) < 1) {
        run.text += upper ? text.toUpperCase() : text
        const right = Math.max(run.x + run.w, x + w)
        run.x = Math.min(run.x, x)
        run.w = right - run.x
        return
      }
      run = { kind: 'text', text: upper ? text.toUpperCase() : text, x, y, w, h, ...look }
      steps.push(run)
    }
    for (const word of words.segment(node.data))
      if (collapses || word.segment !== '\n') add(word.index, word.index + word.segment.length)
  }

  const visit = (el: Element, above: number) => {
    // Others come and go without a new picture; what they have picked is drawn over it.
    if (el.classList.contains('presence-outline')) return
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility === 'hidden') return
    const alpha = above * Number(style.opacity)
    if (alpha === 0) return
    if (el instanceof SVGGeometryElement) {
      const path = geometry(el)
      const to = el.getScreenCTM()
      if (!path || !to) return
      const fill = CLEAR.test(style.fill) ? null : style.fill
      const stroke = CLEAR.test(style.stroke) ? null : style.stroke
      const matrix = new DOMMatrix([
        to.a / k,
        to.b / k,
        to.c / k,
        to.d / k,
        (to.e - at.left) / k,
        (to.f - at.top) / k,
      ])
      steps.push({
        kind: 'path',
        path,
        matrix,
        fill,
        stroke,
        width: px(style.strokeWidth),
        cap: style.strokeLinecap as CanvasLineCap,
        join: style.strokeLinejoin as CanvasLineJoin,
        dash: style.strokeDasharray === 'none' ? [] : style.strokeDasharray.split(/[\s,]+/).map(px),
        alpha,
      })
      return
    }
    const r = el.getBoundingClientRect()
    const box = {
      x: (r.left - at.left) / k,
      y: (r.top - at.top) / k,
      w: r.width / k,
      h: r.height / k,
      radius: px(style.borderTopLeftRadius),
    }
    let clipped = false
    if (el instanceof HTMLElement) {
      const width = px(style.borderTopWidth)
      const border =
        width && style.borderTopStyle !== 'none' ? { width, color: style.borderTopColor } : null
      const fill = CLEAR.test(style.backgroundColor) ? null : style.backgroundColor
      if (fill || border) steps.push({ kind: 'box', ...box, fill, border, alpha })
      if (style.overflowY === 'hidden') {
        clipped = true
        steps.push({ kind: 'clip', ...box })
      }
      if (style.display === 'list-item') {
        const size = px(style.fontSize)
        const lead = px(style.lineHeight) || size * 1.35
        const item = el as HTMLLIElement
        if (item.parentElement?.tagName === 'OL')
          steps.push({
            kind: 'text',
            text: `${item.value || [...item.parentElement.children].indexOf(item) + 1}.`,
            x: box.x - size * 1.4,
            y: box.y,
            w: size * 1.2,
            h: lead,
            color: style.color,
            alpha,
            font: `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
            dir: 'ltr',
            line: null,
            spacing: '0px',
          })
        else
          steps.push({
            kind: 'dot',
            x: box.x - size * 0.82,
            y: box.y + lead / 2 + size * 0.04,
            r: size * 0.17,
            color: style.color,
            alpha,
          })
      }
    }
    for (const child of el.childNodes) {
      if (child instanceof Text) readText(child, style, alpha)
      else if (child instanceof Element) visit(child, alpha)
    }
    if (clipped) steps.push({ kind: 'unclip' })
  }
  for (const child of root.children) visit(child, 1)
  const plain: Picture['plain'] = []
  while (steps[0]?.kind === 'box' && (floor ? !plain.length : steps[0].w * steps[0].h > BIG)) {
    plain.push(steps[0])
    steps.shift()
  }
  let [left, top, right, bottom] = plain.length
    ? [Infinity, Infinity, -Infinity, -Infinity]
    : [0, 0, width, height]
  for (const step of steps) {
    if (step.kind !== 'box' && step.kind !== 'text') continue
    left = Math.min(left, step.x)
    top = Math.min(top, step.y)
    right = Math.max(right, step.x + step.w)
    bottom = Math.max(bottom, step.y + step.h)
  }
  if (left > right) [left, top, right, bottom] = [0, 0, 0, 0]
  return {
    steps,
    plain,
    x: left - MARGIN,
    y: top - MARGIN,
    width: right - left + MARGIN * 2,
    height: bottom - top + MARGIN * 2,
  }
}

/** Paints the picture `scale` device pixels to a board one. */
export function paint(
  { x: left, y: top, width, height, steps }: Picture,
  scale: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(width * scale))
  canvas.height = Math.max(1, Math.ceil(height * scale))
  const g = canvas.getContext('2d')
  if (!g) return canvas
  g.scale(scale, scale)
  g.translate(-left, -top)
  g.textBaseline = 'alphabetic'
  g.textAlign = 'left'
  for (const step of steps) {
    if (step.kind === 'unclip') {
      g.restore()
      continue
    }
    if (step.kind === 'clip') {
      g.save()
      g.beginPath()
      g.roundRect(step.x, step.y, step.w, step.h, step.radius)
      g.clip()
      continue
    }
    g.globalAlpha = step.alpha
    if (step.kind === 'box') {
      const { x, y, w, h, radius, fill, border } = step
      const round = Math.min(radius, w / 2, h / 2)
      if (fill) {
        g.fillStyle = fill
        g.beginPath()
        g.roundRect(x, y, w, h, round)
        g.fill()
      }
      if (border) {
        const half = border.width / 2
        g.strokeStyle = border.color
        g.lineWidth = border.width
        g.setLineDash([])
        g.beginPath()
        g.roundRect(x + half, y + half, w - half * 2, h - half * 2, Math.max(0, round - half))
        g.stroke()
      }
    } else if (step.kind === 'path') {
      g.save()
      g.transform(
        step.matrix.a,
        step.matrix.b,
        step.matrix.c,
        step.matrix.d,
        step.matrix.e,
        step.matrix.f,
      )
      if (step.fill) {
        g.fillStyle = step.fill
        g.fill(step.path)
      }
      if (step.stroke && step.width) {
        g.strokeStyle = step.stroke
        g.lineWidth = step.width
        g.lineCap = step.cap
        g.lineJoin = step.join
        g.setLineDash(step.dash)
        g.stroke(step.path)
      }
      g.restore()
    } else if (step.kind === 'dot') {
      g.fillStyle = step.color
      g.beginPath()
      g.arc(step.x, step.y, step.r, 0, Math.PI * 2)
      g.fill()
    } else {
      g.font = step.font
      g.fillStyle = step.color
      g.direction = step.dir
      if ('letterSpacing' in g) g.letterSpacing = step.spacing
      const m = g.measureText(step.text)
      const tall = m.fontBoundingBoxAscent + m.fontBoundingBoxDescent
      const base = step.y + (step.h - tall) / 2 + m.fontBoundingBoxAscent
      g.fillText(step.text, step.x, base)
      if (step.line) {
        const size = m.fontBoundingBoxAscent
        const y = step.line === 'under' ? base + size * 0.12 : base - size * 0.3
        g.fillRect(step.x, y, step.w, Math.max(1, size * 0.06))
      }
    }
  }
  return canvas
}

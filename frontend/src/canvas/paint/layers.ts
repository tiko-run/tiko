export type Rect = { x: number; y: number; width: number; height: number }
export type Point = { x: number; y: number }

/** An element or an arrow of the board, the lowest first; an arrow has a line, not a box. */
export type Layer = { id: string; box: Rect; line?: Point[]; html: boolean }

const apart = (a: Rect, b: Rect) =>
  a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height

function crosses(line: Point[], { x, y, width, height }: Rect) {
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    // The piece from `from` to `to` of its length is inside each side so far (Liang-Barsky).
    let [from, to] = [0, 1]
    const sides = [
      [-dx, a.x - x],
      [dx, x + width - a.x],
      [-dy, a.y - y],
      [dy, y + height - a.y],
    ]
    for (const [step, room] of sides) {
      if (step === 0) {
        if (room < 0) to = -1
      } else if (step < 0) from = Math.max(from, room / step)
      else to = Math.min(to, room / step)
    }
    if (from <= to) return true
  }
  return false
}

export const lineBox = (line: Point[]): Rect => {
  const xs = line.map((p) => p.x)
  const ys = line.map((p) => p.y)
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

function touch(a: Layer, b: Layer) {
  if (apart(a.box, b.box)) return false
  if (a.line && b.line) return true
  if (a.line) return crosses(a.line, b.box)
  if (b.line) return crosses(b.line, a.box)
  return true
}

/**
 * The HTML lies over the whole canvas. So what is above an HTML element and touches it has to be
 * HTML too, and then so has what touches that. Gives the ids that are HTML only for this.
 */
export function lifted(layers: Layer[]): Set<string> {
  const below: Layer[] = []
  const up = new Set<string>()
  for (const layer of layers) {
    if (!layer.html) {
      if (!below.some((under) => touch(layer, under))) continue
      up.add(layer.id)
    }
    below.push(layer)
  }
  return up
}

/** How far a point is from a line. */
export function distance(line: Point[], { x, y }: Point) {
  let best = Infinity
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const [dx, dy] = [b.x - a.x, b.y - a.y]
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)))
    best = Math.min(best, Math.hypot(x - a.x - t * dx, y - a.y - t * dy))
  }
  return best
}

/** The pieces of a line that are drawn, by an SVG dash list along its length. */
export function pieces(line: Point[], dashes: string | null): Point[][] {
  if (!dashes) return [line]
  const lengths = dashes.split(/[\s,]+/).map(Number)
  const out: Point[][] = []
  let [at, left, on] = [0, lengths[0] ?? Infinity, true]
  let piece: Point[] = line.length ? [line[0]] : []
  for (let i = 1; i < line.length; i++) {
    let a = line[i - 1]
    const b = line[i]
    let rest = Math.hypot(b.x - a.x, b.y - a.y)
    while (rest > left) {
      const k = left / rest
      a = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
      rest -= left
      if (on) out.push([...piece, a])
      piece = [a]
      on = !on
      left = lengths[++at % lengths.length] || 1e-6
    }
    left -= rest
    piece.push(b)
  }
  if (on && piece.length > 1) out.push(piece)
  return out
}

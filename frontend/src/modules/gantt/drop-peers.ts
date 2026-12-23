import type { DropTarget } from '@/modules/gantt/drag'

type Point = { x: number; y: number }

/** Rows of one Gantt over another: where the pointer and the ghost are, and how big they are. */
export type Visit = {
  /** The ghost's top left corner on screen. */
  ghost: Point
  startDepth: number
  /** How many levels the rows reach below their top ones. */
  deepest: number
  /** Rows lifted, for the gap. */
  count: number
}

/** A Gantt on the board that takes rows dragged out of another one. */
export type DropPeer = {
  box: () => DOMRect | undefined
  /** Opens the gap and says where the rows would land; null closes it. */
  hover: (visit: Visit | null) => DropTarget | null
}

// The Gantts drawn on the open board. A drag is one tab's own, so nothing of this is shared.
const peers = new Map<string, DropPeer>()

export function joinPeers(id: string, peer: DropPeer) {
  peers.set(id, peer)
  return () => {
    if (peers.get(id) === peer) peers.delete(id)
  }
}

/** The Gantt under the pointer, other than the one the rows are from. */
export function peerAt(point: Point, own: string): { id: string; peer: DropPeer } | null {
  const under = [...peers].filter(([id, peer]) => {
    const box = id === own ? undefined : peer.box()
    return (
      box &&
      point.x >= box.left &&
      point.x <= box.right &&
      point.y >= box.top &&
      point.y <= box.bottom
    )
  })
  if (under.length > 1) {
    // Overlapping Gantts: the one on top, as the page draws them.
    const drawn = document
      .elementsFromPoint(point.x, point.y)
      .map((el) => el.closest<HTMLElement>('.react-flow__node')?.dataset.id)
    under.sort(([a], [b]) => drawn.indexOf(a) - drawn.indexOf(b))
  }
  return under[0] ? { id: under[0][0], peer: under[0][1] } : null
}

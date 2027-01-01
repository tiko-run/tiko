import type { EdgeChange, NodeChange } from '@xyflow/react'
import type { AppEdge, AppNode } from '@/canvas/types'

type Marked = { selected?: boolean }
type Side<C> = {
  /** What xyflow holds of it: it reads the marks from there on the next step. */
  marksOf: (id: string) => Marked[]
  /** Shows it on the canvas; false when it is HTML and React has to. */
  mark: (id: string, selected: boolean) => boolean
  pass: (changes: C[]) => void
}

/**
 * Picking by a box past React. Each step told it of a few more elements, and it and xyflow went
 * over the whole board for them. Now what is a picture is marked on the canvas and in xyflow's own
 * objects, and React hears of all of it once, when the box is let go.
 */
export function createBox(drawing: () => boolean) {
  const sides = <C extends NodeChange<AppNode> | EdgeChange<AppEdge>>() => {
    const held = new Map<string, boolean>()
    let pass: Side<C>['pass'] = () => {}
    return {
      change(changes: C[], side: Side<C>) {
        pass = side.pass
        const rest = !drawing()
          ? changes
          : changes.filter((change) => {
              if (change.type !== 'select') return true
              if (!side.mark(change.id, change.selected)) {
                // It was a picture a moment ago: what React hears now is the later word.
                held.delete(change.id)
                return true
              }
              held.set(change.id, change.selected)
              for (const item of side.marksOf(change.id)) item.selected = change.selected
              return false
            })
        if (rest.length) side.pass(rest)
      },
      settle() {
        if (!held.size) return
        const changes = [...held].map(([id, selected]) => ({ type: 'select', id, selected }) as C)
        held.clear()
        pass(changes)
      },
    }
  }
  const nodes = sides<NodeChange<AppNode>>()
  const edges = sides<EdgeChange<AppEdge>>()
  return {
    nodes: nodes.change,
    edges: edges.change,
    settle() {
      nodes.settle()
      edges.settle()
    },
  }
}

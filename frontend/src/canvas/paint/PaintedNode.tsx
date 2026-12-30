import { useStoreApi, type NodeProps } from '@xyflow/react'
import { useContext, useEffect, useMemo, useReducer, useState, type ComponentType } from 'react'
import type { LiveView } from '@/canvas/live-view'
import { createStage, StageContext } from '@/canvas/paint/stage'
import { PAINTED } from '@/canvas/paint/enabled'
import { FarContext } from '@/canvas/readonly'
import type { AppEdge, AppNode, Turned } from '@/canvas/types'
import { useTheme } from '@/lib/theme'

/**
 * An element that is a picture on the canvas at rest and the full one in hand. `Light` is what
 * the picture is taken of; `useLook` returns what else it depends on, such as a card's task.
 * With `floor` only its fill is on the canvas: others lie on it.
 */
export function paintedView<P extends NodeProps>(
  Old: ComponentType<P>,
  Full: ComponentType<P>,
  Light: ComponentType<P>,
  {
    useLook = () => null,
    floor = false,
  }: { useLook?: (props: P) => unknown; floor?: boolean } = {},
) {
  if (!PAINTED) return Old
  function Painted(props: P) {
    const stage = useContext(StageContext)
    const { id, data, width, height, selected, dragging } = props
    const [, redraw] = useReducer((n: number) => n + 1, 0)
    useEffect(() => stage?.watch(id, floor, redraw), [stage, id])
    const look = useLook(props)
    const { resolved } = useTheme()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new object whenever one changes
    const version = useMemo(() => ({}), [data, width, height, look, resolved])
    const turned = Boolean((data as Turned).rotation)
    // One in hand is HTML, to work on. Several are only moved, styled or removed: they stay
    // pictures, and picking or letting go of a hundred of them changes no element.
    const pack = Boolean(selected && !turned && !floor && stage?.several())
    const live = !pack && Boolean(selected || dragging || turned || stage?.isHovered(id))
    const { empty, size, current } = stage?.see(id, version, live, pack) ?? {
      empty: false,
      size: null,
      current: true,
    }
    if (floor && size)
      return (
        <div className="over-its-fill contents">
          <Full {...props} />
        </div>
      )
    if (live) return <Full {...props} />
    // A press belongs to the wrapper: what is here goes as the pointer comes, and the browser drops
    // a click whose first half was on something that is gone.
    if (empty && size) return <div style={size} className="pointer-events-none" />
    return (
      <FarContext.Provider value={false}>
        <div className="pointer-events-none contents">
          {/* The picture is taken without the outline, which is drawn over it. */}
          <Light {...props} selected={selected && !(pack && !current)} />
        </div>
      </FarContext.Provider>
    )
  }
  Painted.displayName = `Painted(${Full.displayName ?? Full.name})`
  return Painted
}

/** The stage of this board, or null with the old drawing. */
export function useStage(live: LiveView) {
  const store = useStoreApi<AppNode, AppEdge>()
  const [stage] = useState(() => (PAINTED ? createStage(store, live) : null))
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    // The board's own elements are there only once xyflow knows its size.
    const check = () => {
      const { width, height, panZoom } = store.getState()
      if (width && height && panZoom) setMounted(true)
    }
    check()
    return store.subscribe(check)
  }, [store])
  useEffect(() => {
    if (!stage || !mounted) return
    let end = () => {}
    void Promise.all([stage.start(), document.fonts.ready]).then(([stop]) => {
      end = stop
    })
    // For scripts/load/zoom, which cannot read a canvas.
    Object.assign(window, { tikoStage: stage })
    return () => {
      end()
      stage.stop()
    }
  }, [stage, mounted])
  return stage
}

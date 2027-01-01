import { useStoreApi, type NodeProps } from '@xyflow/react'
import { useContext, useEffect, useMemo, useReducer, useState, type ComponentType } from 'react'
import type { LiveView } from '@/canvas/live-view'
import { createStage, StageContext } from '@/canvas/paint/stage'
import { PAINTED } from '@/canvas/paint/enabled'
import { SIDES } from '@/canvas/nodes/Handles'
import { turned } from '@/canvas/nodes/Rotator'
import { FarContext } from '@/canvas/readonly'
import { sideInset } from '@/canvas/shapes'
import type { AppEdge, AppNode, Turned } from '@/canvas/types'
import { useTheme } from '@/lib/theme'
import { cn } from '@/lib/utils'

/**
 * The arrow dots of an element while xyflow needs them in the page: to catch the end of an arrow
 * near it, or to measure where they are. Not its `Handle`, which listens to the store.
 */
function Dots({ id, data, seen }: { id: string; data: object; seen: boolean }) {
  const flow = useStoreApi().getState().rfId
  const { shape } = data as { shape?: Parameters<typeof sideInset>[0] }
  const inset = shape ? `${sideInset(shape)}%` : undefined
  return (
    <div className={cn('contents', !seen && 'invisible')}>
      {SIDES.map(({ id: side, position }) => (
        <div
          key={side}
          data-id={`${flow}-${id}-${side}-source`}
          data-nodeid={id}
          data-handleid={side}
          data-handlepos={position}
          className={`react-flow__handle react-flow__handle-${position} source connectable connectableend`}
          style={inset ? { l: { left: inset }, r: { right: inset } }[side as 'l' | 'r'] : undefined}
        />
      ))}
    </div>
  )
}

/**
 * An element that is a picture on the canvas at rest and the full one in hand. `Light` is what
 * the picture is taken of; `useLook` returns what else it depends on, such as a card's task.
 * With `floor` only its fill is on the canvas: others lie on it.
 */
export function paintedView<P extends NodeProps, L = null>(
  Old: ComponentType<P>,
  Full: ComponentType<P>,
  Light: ComponentType<P>,
  {
    useLook = () => null as L,
    inFull = () => false,
    useHtml = () => false,
    floor = false,
  }: {
    useLook?: (props: P) => L
    /** Whether `Light` would say less than the full element, which the picture is taken of then. */
    inFull?: (props: P, look: L) => boolean
    /** Whether it moves or has buttons to press, and stays HTML. */
    useHtml?: (props: P) => boolean
    floor?: boolean
  } = {},
) {
  if (!PAINTED) return Old
  function Painted(props: P) {
    const stage = useContext(StageContext)
    const { id, data, width, height, selected, dragging } = props
    const [, redraw] = useReducer((n: number) => n + 1, 0)
    useEffect(() => stage?.watch(id, floor, redraw), [stage, id])
    const look = useLook(props)
    const html = useHtml(props)
    const { resolved } = useTheme()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new object whenever one changes
    const version = useMemo(() => ({}), [data, width, height, look, resolved])
    const { rotation } = data as Turned
    const dots = stage?.dotsOf(id)
    // One in hand is HTML, to work on. Several are only moved, styled or removed: they stay
    // pictures, and picking or letting go of a hundred of them changes no element.
    const pack = Boolean(selected && !html && !floor && stage?.several())
    const live = !pack && Boolean(html || selected || dragging || stage?.isHovered(id))
    const { empty, size, spot, current, up } = stage?.see(id, version, live, pack) ?? {
      empty: false,
      size: null,
      spot: null,
      current: true,
      up: false,
    }
    const boxed = empty && !floor
    useEffect(() => (boxed ? stage?.name(id) : undefined), [stage, id, boxed])
    if (stage?.failed()) return <Old {...props} />
    if (floor && size)
      return (
        // Lifted over something that is HTML, the frame is all HTML, its fill too.
        <div className={cn('contents', !up && 'over-its-fill')}>
          <Full {...props} />
        </div>
      )
    if (live) return <Full {...props} />
    // A press belongs to the wrapper: what is here goes as the pointer comes, and the browser drops
    // a click whose first half was on something that is gone.
    if (empty && size)
      return (
        <div
          style={{ ...size, ...turned(rotation) }}
          // Turned, it reaches out of its wrapper, and so do the reactions under it.
          className={rotation ? undefined : 'pointer-events-none'}
        >
          {spot && <div className="pointer-events-auto absolute" style={spot} />}
          {dots && <Dots id={id} data={data} seen={dots === 'seen'} />}
        </div>
      )
    const Shown = rotation || inFull(props, look) ? Full : Light
    return (
      <FarContext.Provider value={false}>
        <div className="pointer-events-none contents">
          {/* The picture is taken without the outline, which is drawn over it. */}
          <Shown {...props} selected={selected && !(pack && !current)} />
          {dots && Shown !== Full && <Dots id={id} data={data} seen={dots === 'seen'} />}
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
    stage.start().catch((error: unknown) => {
      console.error('The board is drawn in HTML: PixiJS did not start', error)
      stage.fail()
    })
    // For scripts/load/zoom, which cannot read a canvas.
    Object.assign(window, { tikoStage: stage })
    return () => stage.stop()
  }, [stage, mounted])
  return stage
}

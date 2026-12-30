import { useReactFlow } from '@xyflow/react'
import { useLiveZoom } from '@/canvas/live-view'
import { ArrowLeft, Map as MapIcon, Maximize, Minus, Plus, type LucideIcon } from 'lucide-react'
import type { ComponentProps } from 'react'
import { reducedMotion } from '@/canvas/fly'
import { Button } from '@/components/ui/button'

type Props = {
  onFit: () => void
  /** Set while there is a place to go back to. */
  onBack?: () => void
  minimapShown: boolean
  /** The whole board is on screen, so there is nothing for a map to show. */
  boardFits: boolean
  onMinimap: () => void
}

function Tool({ Icon, ...props }: { Icon: LucideIcon } & ComponentProps<typeof Button>) {
  return (
    <Button variant="ghost" size="icon" {...props}>
      <Icon strokeWidth={1.75} />
    </Button>
  )
}

/** Bottom right: the way back, the minimap, and the zoom with its value. */
export function ZoomBar({ onFit, onBack, minimapShown, boardFits, onMinimap }: Props) {
  const { zoomIn, zoomOut, zoomTo } = useReactFlow()
  const percent = useLiveZoom((zoom) => Math.round(zoom * 100))
  const duration = reducedMotion() ? 0 : 140
  const map = boardFits
    ? 'The whole board is on screen'
    : minimapShown
      ? 'Hide minimap'
      : 'Show minimap'
  return (
    // Back comes and goes on the left, so the buttons after it stay where they are.
    <div className="surface-chrome flex items-center p-1">
      {onBack && (
        <Tool
          Icon={ArrowLeft}
          title="Back to where you were (B)"
          aria-label="Back to where you were"
          onClick={onBack}
        />
      )}
      <Tool
        Icon={MapIcon}
        className="max-sm:hidden"
        title={map}
        aria-label={minimapShown ? 'Hide minimap' : 'Show minimap'}
        aria-pressed={minimapShown}
        disabled={boardFits}
        onClick={onMinimap}
      />
      <Tool Icon={Maximize} title="Fit view" aria-label="Fit view" onClick={onFit} />
      {/* A phone zooms with a pinch. */}
      <div className="flex items-center max-sm:hidden">
        <span className="bg-border mx-1 h-4 w-px" />
        <Tool
          Icon={Minus}
          title="Zoom out"
          aria-label="Zoom Out"
          onClick={() => void zoomOut({ duration })}
        />
        <Button
          variant="ghost"
          className="w-12 px-0 text-ui font-normal tabular-nums"
          title="Zoom to 100%"
          aria-label={`Zoom ${percent}%, set to 100%`}
          onClick={() => void zoomTo(1, { duration })}
        >
          {percent}%
        </Button>
        <Tool
          Icon={Plus}
          title="Zoom in"
          aria-label="Zoom In"
          onClick={() => void zoomIn({ duration })}
        />
      </div>
    </div>
  )
}

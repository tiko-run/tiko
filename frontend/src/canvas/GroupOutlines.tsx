import { ViewportPortal } from '@xyflow/react'
import { Lock } from 'lucide-react'
import { useMemo } from 'react'
import { around, boxesOf } from '@/canvas/align'
import { isStandIn } from '@/canvas/clipboard'
import { pickedGroups } from '@/canvas/groups'
import { useLiveZoom } from '@/canvas/live-view'
import { lockOf } from '@/canvas/lock'
import type { AppNode } from '@/canvas/types'

const PAD_PX = 6

/** A thin line around each selected group; a lock on it tells why the group does not move. */
export function GroupOutlines({ nodes }: { nodes: AppNode[] }) {
  const zoom = useLiveZoom((now) => now)
  // Apart from the zoom, which draws this again on every step.
  const picked = useMemo(() => {
    // A copying drag also draws where the originals stay.
    const own = nodes.filter((n) => !isStandIn(n.id))
    const groups = pickedGroups(own)
    const boxes = new Map(
      boxesOf(
        groups.flatMap(([, members]) => members),
        own,
      ).map((box) => [box.id, box]),
    )
    return groups.map(([id, members]) => ({
      id,
      locked: members.some(lockOf),
      box: around(members.map((n) => boxes.get(n.id)!)),
    }))
  }, [nodes])
  if (picked.length === 0) return null
  const pad = PAD_PX / zoom
  return (
    <ViewportPortal>
      {picked.map(({ id, box, locked }) => (
        <div
          key={id}
          data-testid="group-outline"
          // Goes along in a drag; a locked group stays (canvas/paint/stage.ts).
          data-carried={locked ? undefined : true}
          aria-hidden
          className="border-primary/60 pointer-events-none absolute top-0 left-0 z-[1001] border-solid"
          style={{
            transform: `translate(${box.x - pad}px, ${box.y - pad}px)`,
            width: box.width + 2 * pad,
            height: box.height + 2 * pad,
            // The board is scaled by the zoom: the line stays 1px on screen.
            borderWidth: 1 / zoom,
            borderRadius: 8 / zoom,
          }}
        >
          {locked && (
            <span
              data-testid="group-lock"
              className="bg-card text-muted-foreground absolute top-0 left-0 flex size-5 items-center justify-center rounded-full border shadow-raised"
              style={{ transform: `translate(-50%, -50%) scale(${1 / zoom})` }}
            >
              <Lock className="size-3" strokeWidth={2} />
            </span>
          )}
        </div>
      ))}
    </ViewportPortal>
  )
}

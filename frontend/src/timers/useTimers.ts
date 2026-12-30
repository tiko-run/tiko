import { useEffect, useMemo, useRef, useState } from 'react'
import type { Task } from '@/api/tasks'
import { taskRef } from '@/canvas/tasks-context'
import type { AppNode, TimerData, TimerNode } from '@/canvas/types'
import { useTitleCount } from '@/lib/page-title'
import { alertKey, claim, ring } from './alerts'
import { holderLabel } from './attach'
import { useNow } from './clock'
import { formatClock } from './time'
import { checkStatus, describeWatch, goesOffAt, timerState, type TimerState } from './timer'

export type TimerEntry = {
  id: string
  note: string
  state: TimerState
  /** When it goes off next; null while it waits for a status. */
  at: number | null
  holder?: string
  watch?: TimerData['watch']
}
export type FiredTimer = TimerEntry & { at: number }

// A background tab wakes once a minute: a longer silence means the computer slept.
const SLEPT_MS = 2 * 60_000

/** Every timer of the board with its state, soonest first. */
export function listTimers(nodes: AppNode[], now: number): TimerEntry[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  return nodes
    .filter((n): n is TimerNode => n.type === 'timer')
    .map((n) => {
      const parent = n.parentId ? byId.get(n.parentId) : undefined
      return {
        id: n.id,
        note: n.data.note,
        state: timerState(n.data, now),
        at: goesOffAt(n.data),
        holder: parent && holderLabel(parent),
        watch: n.data.watch,
      }
    })
    .sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))
}

type Options = {
  board: string
  tasks: Record<string, Task>
  onOpen: (id: string) => void
  onChange: (id: string, change: (data: TimerData) => TimerData) => void
}

/**
 * Timers that went off on this board: alerts each once, with a chime and a browser
 * notification while the board is open, quietly for those that went off while it was closed.
 * Status timers go off when the board's refresh shows their task in another status.
 */
export function useTimers(nodes: AppNode[], { board, tasks, onOpen, onChange }: Options) {
  const now = useNow()
  const [openedAt] = useState(() => Date.now())
  const [missed, setMissed] = useState(0)
  const onOpenRef = useRef(onOpen)

  const timers = useMemo(() => listTimers(nodes, now), [nodes, now])
  const fired = useMemo(() => timers.filter((t): t is FiredTimer => t.state === 'fired'), [timers])
  const firedKey = fired.map((t) => alertKey(board, t.id, t.at)).join()
  const firedRef = useRef(fired)
  // One try each: a tab that could not sound then must not sound for it later.
  const rung = useRef(new Set<string>())
  const ticked = useRef(openedAt)
  const wokeAt = useRef(0)

  // Before the alerts below: they ask whether the clock has just jumped.
  useEffect(() => {
    if (now - ticked.current > SLEPT_MS) wokeAt.current = now
    ticked.current = now
  }, [now])

  useEffect(() => {
    onOpenRef.current = onOpen
    firedRef.current = fired
  })

  useEffect(() => {
    const key = (t: FiredTimer) => alertKey(board, t.id, t.at)
    const late = firedRef.current.filter((t) => t.at < openedAt)
    claim(late.map(key), (won) => setMissed((count) => count + won.length))
    // The computer slept through these: they have their notes, a burst of alerts helps nobody.
    const live = firedRef.current.filter((t) => t.at >= openedAt && !rung.current.has(key(t)))
    for (const t of live) rung.current.add(key(t))
    const slept = live.filter(
      (t) => t.at <= wokeAt.current || (Date.now() - t.at > SLEPT_MS && !t.watch),
    )
    claim(slept.map(key), () => {})
    ring(
      live
        .filter((t) => !slept.includes(t))
        .map((t) => ({
          key: key(t),
          tag: `${board}:${t.id}`,
          title: t.note || 'Reminder',
          body: [
            t.holder && `On ${t.holder}`,
            t.watch ? describeWatch(t.watch) : `Set for ${formatClock(t.at)}`,
          ]
            .filter(Boolean)
            .join(' · '),
          open: () => onOpenRef.current(t.id),
        })),
    )
    // firedKey changes exactly when the set of timers that went off changes; openedAt never does.
  }, [firedKey, openedAt, board])

  useEffect(() => {
    for (const node of nodes) {
      if (node.type !== 'timer' || !node.data.watch) continue
      const task = tasks[taskRef(node.data.watch)]
      if (checkStatus(node.data, task, Date.now())) {
        onChange(node.id, (data) => checkStatus(data, task, Date.now()) ?? data)
      }
    }
  }, [nodes, tasks, onChange])

  useTitleCount(fired.length)

  return { timers, fired, missed, dismissMissed: () => setMissed(0) }
}

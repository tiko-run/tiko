import type { ReactNode } from 'react'
import type { Task } from '@/api/tasks'
import type { AppNode, TimerData } from '@/canvas/types'
import { useNow } from './clock'
import { useTimerPanelOpen } from './panel'
import { formatClock } from './time'
import { describeWatch, finish, snooze } from './timer'
import { TimerButton, TimerPanel } from './TimerList'
import { TimerNotes } from './TimerNotes'
import { useElsewhereNotes } from './useElsewhereNotes'
import { useTimers } from './useTimers'
import { topOverlay } from '@/lib/overlays'

type Props = {
  board: string
  nodes: AppNode[]
  tasks: Record<string, Task>
  onOpen: (id: string) => void
  onChange: (id: string, change: (data: TimerData) => TimerData) => void
  /** Sits right of the timer button in the top right row: the sync indicator. */
  children: ReactNode
}

// Its own component, so the once-a-second tick re-renders only the timer UI, not the board.
export function BoardTimers({ board, nodes, tasks, onOpen, onChange, children }: Props) {
  const now = useNow()
  const { timers, fired, missed, dismissMissed } = useTimers(nodes, {
    board,
    tasks,
    onOpen,
    onChange,
  })
  const panelOpen = useTimerPanelOpen()
  const onDone = (id: string) => onChange(id, (data) => finish(data, Date.now()))
  const onSnooze = (id: string, at: number) => onChange(id, (data) => snooze(data, at))
  const elsewhere = useElsewhereNotes(board)
  const own = fired.map((timer) => ({
    key: timer.id,
    title: timer.note || 'Reminder',
    detail: [
      timer.holder && `On ${timer.holder}`,
      timer.watch ? describeWatch(timer.watch) : `Went off at ${formatClock(timer.at)}`,
    ]
      .filter(Boolean)
      .join(' · '),
    open: () => onOpen(timer.id),
    done: () => onDone(timer.id),
    snooze: (at: number) => onSnooze(timer.id, at),
  }))

  return (
    <>
      <div
        ref={topOverlay}
        className="surface-chrome absolute top-4 right-4 max-sm:top-17 z-10 flex items-center p-1 text-ui"
      >
        <TimerButton timers={timers} now={now} />
        {children}
      </div>
      {panelOpen ? (
        <TimerPanel timers={timers} now={now} onOpen={onOpen} onDone={onDone} onSnooze={onSnooze} />
      ) : (
        <TimerNotes
          // Of other boards first: they came just now, and nothing else here speaks of them.
          notes={[...elsewhere, ...own]}
          missed={missed}
          onDismissMissed={dismissMissed}
        />
      )}
    </>
  )
}

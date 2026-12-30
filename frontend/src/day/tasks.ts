import { useQueries, useQuery } from '@tanstack/react-query'
import { createContext, useContext, useMemo } from 'react'
import { ApiError } from '@/api/client'
import { listMySources, listMyTasks, type MySource } from '@/api/day'
import { getSettings } from '@/api/settings'
import type { Task } from '@/api/tasks'
import { monday } from '@/calendar/grid'
import { parseDay, type Day } from '@/modules/gantt/timeline'

/** A tracker whose tasks are old or missing. */
export type Late = {
  id: string
  name: string
  why: string
  /** When its tasks were last read; null when they never were. */
  syncedAt: string | null
  /** Seconds until tiko asks it again, when it was told to wait. */
  wait: number | null
  /** It refused the token: only the person can help. */
  refused: boolean
}

export type MyTasksNow = {
  tasks: Task[]
  /** Trackers that have not answered since My day was first opened. */
  waiting: MySource[]
  late: Late[]
  notCovered: MySource[]
  /** The person has connected no tracker. */
  none: boolean
  /** More tasks exist than are here, and some of those have a due date. */
  more: boolean
  moreDated: boolean
  /** Tasks come from more than one tracker. */
  mixed: boolean
}

export const MyTasksContext = createContext<MyTasksNow | null>(null)

/** The person's own open tasks, asked for once for every widget. */
export function useMyTasks(): MyTasksNow {
  const now = useContext(MyTasksContext)
  if (!now) throw new Error('a widget reads my tasks outside My day')
  return now
}

const REFUSED = /_(rejected|unauthorized)$/
const DEFAULT_INTERVAL_S = 30

/** Asks each tracker by itself, while My day is open. */
export function useAskMyTasks(person: string): MyTasksNow {
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings })
  const every = settings.data?.refresh_interval_s ?? DEFAULT_INTERVAL_S
  // Read again while it is open: a tracker may be connected or removed in another tab.
  const sources = useQuery({
    queryKey: ['my-tasks', person],
    queryFn: listMySources,
    retry: false,
    refetchInterval: every * 1000,
  })
  const list = useMemo(() => sources.data ?? [], [sources.data])
  const ready = useMemo(() => list.filter((s) => s.state === 'ready'), [list])
  const answers = useQueries({
    queries: ready.map((source) => ({
      queryKey: ['my-tasks', person, source.id],
      queryFn: () => listMyTasks(source.id),
      retry: false,
      refetchInterval: every * 1000,
    })),
    combine: (results) =>
      results.map(({ data, error }) => {
        // Disconnected, not failing: its last tasks go too.
        const gone = error instanceof ApiError && error.code === 'not_found'
        return gone ? { gone } : { gone, data, error }
      }),
  })

  const failed = sources.error?.message
  return useMemo(() => {
    const late: Late[] = failed
      ? [{ id: '', name: 'tiko', why: failed, syncedAt: null, wait: null, refused: false }]
      : []
    const waiting: MySource[] = []
    ready.forEach((source, i) => {
      const { gone, data, error } = answers[i] ?? {}
      if (gone) return
      const problem = error ? { code: '', message: error.message } : data?.status.error
      if (problem)
        late.push({
          id: source.id,
          name: source.name,
          why: problem.message,
          syncedAt: data?.status.synced_at ?? null,
          wait: ('retry_after' in problem && problem.retry_after) || null,
          refused: REFUSED.test(problem.code),
        })
      else if (!data) waiting.push(source)
    })
    const got = answers.flatMap(({ data }) => data ?? [])
    return {
      tasks: got.flatMap(({ tasks }) => tasks),
      waiting,
      late,
      notCovered: list.filter((s) => s.state === 'not_covered'),
      none: list.length > 0 && ready.length === 0,
      more: got.some((answer) => answer.more),
      moreDated: got.some((answer) => answer.more_dated),
      mixed: ready.length > 1,
    }
  }, [failed, list, ready, answers])
}

const SOON_DAYS = 2

/** Tasks by what they ask of the person, the soonest first. */
export function sortOut(tasks: Task[], now: Day) {
  const days = tasks
    .map((task) => ({ task, due: task.due ? parseDay(task.due) : Infinity }))
    .sort((a, b) => a.due - b.due)
  const pick = (keep: (due: Day, task: Task) => boolean) =>
    days.filter(({ due, task }) => keep(due, task)).map(({ task }) => task)
  return {
    open: pick(() => true),
    overdue: pick((due) => due < now),
    week: pick((due) => due >= now && due <= monday(now) + 6),
    soon: pick(
      (due, task) => due >= now && due <= now + SOON_DAYS && task.status_category === 'new',
    ),
  }
}

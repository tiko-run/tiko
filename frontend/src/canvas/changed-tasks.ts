import { useQuery, type QueryClient } from '@tanstack/react-query'
import { changeTask, type Task, type TaskChange, type TaskDetails } from '@/api/tasks'
import { taskRef } from '@/canvas/tasks-context'

const KEY = ['changed-tasks']
type Changed = Record<string, Task>
const NONE: Changed = {}

/** Tasks changed in this tab, as the server answered: newer than a refresh still on its way. */
export function useChangedTasks(): Changed {
  const { data } = useQuery<Changed>({
    queryKey: KEY,
    queryFn: () => NONE,
    enabled: false,
    initialData: NONE,
    gcTime: Infinity,
  })
  return data
}

// Kept apart from the card that sends: it may close and open again before an answer comes.
const queues = new Map<string, Promise<unknown>>()
/** Versions of a description this tab wrote: from the one it replaced to the one it made. */
const written = new Map<string, Map<number, number>>()

/** The version the person's words stand on, past what they saved themselves meanwhile. */
function standsOn(ref: string, version: number) {
  const mine = written.get(ref)
  let at = version
  for (let next = mine?.get(at); next !== undefined; next = mine?.get(at)) at = next
  return at
}

async function send(client: QueryClient, task: Task, change: TaskChange, version?: number) {
  const ref = taskRef(task)
  const base = version === undefined ? undefined : standsOn(ref, version)
  const details = await changeTask(task, change, base)
  if (base !== undefined && details.description_version > base) {
    const mine = written.get(ref) ?? new Map<number, number>()
    written.set(ref, mine.set(base, details.description_version))
  }
  // A read on its way saw the task as it was.
  await client.cancelQueries({ queryKey: ['task-details', ref] })
  client.setQueryData<TaskDetails>(['task-details', ref], details)
  client.setQueryData<Changed>(KEY, (all) => ({ ...all, [ref]: details.task }))
  void client.invalidateQueries({ queryKey: ['my-tasks'] })
  void client.invalidateQueries({ queryKey: ['find-tasks', task.source] })
  // The query client tells components in the next task: whoever draws the change until it is
  // stored must not drop it before they know, or the old value blinks.
  await new Promise((resolve) => setTimeout(resolve))
  return details
}

/** Changes a task after the changes before it, or an earlier answer could land over a later one. */
export function writeTask(client: QueryClient, task: Task, change: TaskChange, version?: number) {
  const ref = taskRef(task)
  const sent = (queues.get(ref) ?? Promise.resolve()).then(() =>
    send(client, task, change, version),
  )
  const settled = sent.catch(() => undefined)
  queues.set(ref, settled)
  void settled.then(() => {
    if (queues.get(ref) === settled) queues.delete(ref)
  })
  return sent
}

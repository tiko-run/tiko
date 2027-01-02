import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link2, Plus } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'
import { createTask, findTasks, type Task } from '@/api/tasks'
import { StatusLozenge } from '@/canvas/nodes/TaskBits'
import { errorMessage, MAX_REFS, pastedRefs, resolveAll, type Resolved } from '@/canvas/refs'
import { Scroller } from '@/components/Scroller'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { useDebounced } from '@/lib/useDebounced'
import { shortKey } from '@/sources/registry'

const SEARCH_DELAY_MS = 150
// As the server takes it: words past this find nothing more.
const MAX_QUERY = 200

type Choice = { id: string } & (
  { kind: 'new'; title: string } | { kind: 'refs'; refs: string[] } | { kind: 'task'; task: Task }
)

/** Names a new task, or finds one that is there already, so it is not made twice. */
export function NewTaskForm({
  source,
  onAdd,
  onDone,
}: {
  source: string
  onAdd: (tasks: Task[]) => void
  onDone: () => void
}) {
  const [input, setInput] = useState('')
  const [at, setAt] = useState<string | null>(null)
  const list = useId()
  const client = useQueryClient()
  const title = input.trim()
  const asked = useDebounced(title, SEARCH_DELAY_MS).slice(0, MAX_QUERY)
  const found = useQuery({
    queryKey: ['find-tasks', source, asked],
    // Done ones too once words are typed: a finished task is a reason not to make it again.
    queryFn: () => findTasks(source, asked, asked !== ''),
    placeholderData: (previous) => previous,
  })
  const tasks = found.data?.tasks ?? []
  // A key or a link pasted here means a task of a tracker, never a title.
  const refs = pastedRefs(title)?.refs
  const named = tasks.find((task) => task.number?.toLowerCase() === title.toLowerCase())
  const first: Choice[] = []
  if (!named && refs) first.push({ id: 'refs', kind: 'refs', refs })
  // "COVID-19" looks like a key and may still be a title; a link may not.
  if (!named && title && (!refs || (refs.length === 1 && !refs[0].includes('/'))))
    first.push({ id: 'new', kind: 'new', title })
  const choices: Choice[] = [
    ...first,
    ...tasks.map((task): Choice => ({ id: task.key, kind: 'task', task })),
  ]
  // By id: what is found while the person moves through the list does not move the choice.
  // A number typed in full is its task, wherever the last search left it in the list.
  const wanted = at ?? named?.key
  const current = Math.max(
    0,
    choices.findIndex(({ id }) => id === wanted),
  )

  const add = useMutation({
    mutationFn: async (choice: Choice): Promise<Resolved> => {
      if (choice.kind === 'refs') return resolveAll(choice.refs)
      const task = choice.kind === 'task' ? choice.task : await createTask(source, choice.title)
      return { tasks: [task], failed: [] }
    },
    onSuccess: ({ tasks: added, failed }) => {
      void client.invalidateQueries({ queryKey: ['find-tasks', source] })
      if (added.length > 0) onAdd(added)
      if (failed.length === 0) onDone()
      // What was not found stays in the field with its reason, to be fixed.
      else setInput(failed.map(({ ref }) => ref).join(', '))
    },
  })
  const choose = (choice: Choice | undefined) => {
    if (choice && !add.isPending) add.mutate(choice)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      choose(choices[current])
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = choices[current + (event.key === 'ArrowDown' ? 1 : -1)]
      if (!next) return
      setAt(next.id)
      document.getElementById(`${list}-${next.id}`)?.scrollIntoView({ block: 'nearest' })
    }
  }
  const caption = title ? 'Already in tiko' : 'Changed last'

  return (
    <div className="flex flex-col gap-1.5">
      <Input
        aria-label="Name a new task or find one"
        role="combobox"
        aria-expanded
        aria-controls={list}
        aria-activedescendant={choices[current] && `${list}-${choices[current].id}`}
        placeholder="Name a new task or find one"
        value={input}
        onChange={(event) => {
          setInput(event.target.value)
          setAt(null)
          add.reset()
        }}
        onKeyDown={onKeyDown}
        className="h-8 text-ui md:text-ui"
        autoComplete="off"
        autoFocus
      />
      {/* One height whatever it holds, so the form does not jump while a person types. */}
      <Scroller className="h-44">
        <div id={list} role="listbox" aria-label="Tasks">
          {choices.map((choice, i) => (
            <div key={choice.id} role="presentation">
              {choice.kind === 'task' && i === first.length && (
                <p className="text-muted-foreground px-2 pt-1 text-caption">{caption}</p>
              )}
              <Button
                id={`${list}-${choice.id}`}
                variant="row"
                size="row"
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={i === current}
                disabled={add.isPending}
                onClick={() => choose(choice)}
              >
                <ChoiceRow choice={choice} current={i === current} />
              </Button>
            </div>
          ))}
          {found.isSuccess && choices.length === 0 && (
            <p className="text-muted-foreground px-2 py-1 text-ui">
              Tasks made here belong to your workspace. Type a name and press Enter.
            </p>
          )}
        </div>
      </Scroller>
      {(add.data?.failed.length ?? 0) > 0 && (
        <ul role="alert" className="text-destructive text-ui">
          {add.data?.failed.map(({ ref, message }) => (
            <li key={ref}>{`${ref}: ${message}`}</li>
          ))}
        </ul>
      )}
      {(add.isError || found.isError) && (
        <p role="alert" className="text-destructive text-ui">
          {errorMessage(add.error ?? found.error)}
        </p>
      )}
    </div>
  )
}

function ChoiceRow({ choice, current }: { choice: Choice; current: boolean }) {
  if (choice.kind === 'task') {
    const { task } = choice
    return (
      <>
        <span className="text-primary shrink-0 font-mono text-xs tabular-nums">
          {shortKey(task.source, task.key, task)}
        </span>
        <span className="min-w-0 flex-1 truncate" title={task.summary}>
          {task.summary}
        </span>
        <StatusLozenge task={task} />
      </>
    )
  }
  const many = choice.kind === 'refs' && choice.refs.length > 1
  return (
    <>
      {choice.kind === 'new' ? <Plus strokeWidth={1.75} /> : <Link2 strokeWidth={1.75} />}
      <span className="min-w-0 flex-1 truncate">
        {choice.kind === 'new' ? (
          <>
            New task <b className="font-semibold">{choice.title}</b>
          </>
        ) : many ? (
          `Add ${Math.min(choice.refs.length, MAX_REFS)} tasks from your trackers`
        ) : (
          `Add ${choice.refs[0]} from your tracker`
        )}
      </span>
      {current && <Kbd>Enter</Kbd>}
    </>
  )
}

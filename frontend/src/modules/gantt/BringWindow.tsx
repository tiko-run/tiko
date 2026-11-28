import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { getRelations, type Relations, type Task } from '@/api/tasks'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { PopoverContent } from '@/components/ui/popover'
import type { Brought } from '@/modules/gantt/bring'

/** One kind of added task: its tracker and type, the tasks, and their groups added up. */
type Block = {
  id: string
  title: string
  keys: Set<string>
  source: string
  groups: { id: string; label: string; count: number }[]
}

function blocks(relations: Relations, asked: Task[]): Block[] {
  const typeOf = new Map(asked.map((t) => [`${t.source}:${t.key}`, t.type_name || 'Task']))
  const out = new Map<string, Block>()
  for (const [source, found] of Object.entries(relations.sources)) {
    for (const { of, groups } of found) {
      const type = typeOf.get(`${source}:${of}`) ?? 'Task'
      const id = `${source}:${type.toLowerCase()}`
      const block = out.get(id) ?? { id, title: type, keys: new Set(), source, groups: [] }
      block.keys.add(of)
      for (const g of groups.filter((g) => g.kind === 'under')) {
        const known = block.groups.find((x) => x.id === g.id)
        if (known) known.count += g.count
        else block.groups.push({ id: g.id, label: g.label, count: g.count })
      }
      out.set(id, block)
    }
  }
  return [...out.values()].filter((b) => b.groups.length > 0)
}

/** The tasks the ticked groups bring, each under the task it belongs to, in the tracker's order. */
function chosen(relations: Relations, list: Block[], ticked: Record<string, Set<string>>) {
  const items: Brought[] = []
  const tasks: Task[] = []
  for (const block of list) {
    for (const { of, groups } of relations.sources[block.source] ?? []) {
      if (!block.keys.has(of)) continue
      for (const g of groups) {
        if (!ticked[block.id]?.has(g.id)) continue
        for (const task of g.tasks) {
          items.push({ key: task.key, source: task.source, of })
          tasks.push(task)
        }
      }
    }
  }
  return { items, tasks }
}

/** What sits under the brought tasks themselves: one more level, children and sub-tasks. */
function below(next: Relations | undefined) {
  const items: Brought[] = []
  const tasks: Task[] = []
  for (const [, found] of Object.entries(next?.sources ?? {})) {
    for (const { of, groups } of found) {
      for (const g of groups.filter((g) => g.kind === 'under')) {
        for (const task of g.tasks) {
          items.push({ key: task.key, source: task.source, of })
          tasks.push(task)
        }
      }
    }
  }
  return { items, tasks }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * Asks, right after tasks were added to a Gantt, which of the tasks under them to bring along
 * (spec 059). `preview` says how many rows a choice would land, so the button matches the plan.
 */
export function BringWindow({
  relations,
  asked,
  preview,
  onBring,
  onClose,
}: {
  relations: Relations
  asked: Task[]
  preview: (items: Brought[]) => { rows: number; already: number; left: number }
  onBring: (items: Brought[], tasks: Task[]) => void
  onClose: () => void
}) {
  const list = blocks(relations, asked)
  const [ticked, setTicked] = useState<Record<string, Set<string>>>(() =>
    Object.fromEntries(list.map((b) => [b.id, new Set(['children'])])),
  )
  const [deeper, setDeeper] = useState(false)
  const first = chosen(relations, list, ticked)
  // The next level is asked only once its box is ticked, and again when the choice changes.
  const refs = first.tasks.map((t) => ({ key: t.key, source: t.source }))
  const next = useQuery({
    queryKey: ['relations', refs],
    queryFn: () => getRelations(refs),
    enabled: deeper && refs.length > 0,
    staleTime: 60_000,
  })
  const second = deeper ? below(next.data) : { items: [], tasks: [] }
  const waiting = deeper && refs.length > 0 && next.isPending
  const items = [...first.items, ...second.items]
  const counts = preview(items)
  const toggle = (block: string, group: string, on: boolean) =>
    setTicked((now) => {
      const set = new Set(now[block])
      if (on) set.add(group)
      else set.delete(group)
      return { ...now, [block]: set }
    })

  return (
    <PopoverContent
      side="bottom"
      align="start"
      className="flex w-96 flex-col gap-3 p-3 text-[13px]"
      onEscapeKeyDown={onClose}
      onInteractOutside={onClose}
      aria-label="Bring along"
    >
      {list.map((block) => (
        <div key={block.id} className="flex flex-col gap-1.5">
          <div className="font-medium">
            Bring along with{' '}
            {block.keys.size === 1 ? [...block.keys][0] : `${block.keys.size} ${block.title}s`}?
          </div>
          {block.groups.map((g) => (
            <label key={g.id} className="flex items-center gap-2">
              <Checkbox
                checked={ticked[block.id]?.has(g.id) ?? false}
                onCheckedChange={(on) => toggle(block.id, g.id, on === true)}
              />
              <span className="flex-1">{g.label}</span>
              <span className="text-muted-foreground tabular-nums">{g.count}</span>
            </label>
          ))}
        </div>
      ))}
      <label className="flex items-center gap-2 border-t pt-2.5">
        <Checkbox checked={deeper} onCheckedChange={(on) => setDeeper(on === true)} />
        <span className="flex-1">And what is under them too</span>
        <span className="text-muted-foreground tabular-nums">
          {!deeper ? '' : next.isError ? 'not available' : waiting ? '…' : second.items.length}
        </span>
      </label>
      {(counts.already > 0 || counts.left > 0) && (
        <p className="text-muted-foreground">
          {[
            counts.already && `${plural(counts.already, 'task')} already in the plan`,
            counts.left && `${counts.left} left out: the plan is full or too deep`,
          ]
            .filter(Boolean)
            .join('. ')}
          .
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>
          Just the tasks
        </Button>
        <span className="flex-1" />
        <Button
          size="sm"
          disabled={counts.rows === 0 || waiting}
          onClick={() => onBring(items, [...first.tasks, ...second.tasks])}
        >
          Add {counts.rows}
        </Button>
      </div>
    </PopoverContent>
  )
}

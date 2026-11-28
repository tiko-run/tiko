import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { getRelations, type Relations, type Task } from '@/api/tasks'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { PopoverContent } from '@/components/ui/popover'
import type { Brought } from '@/modules/gantt/bring'
import type { GanttContent } from '@/modules/gantt/schema'

export type Rule = NonNullable<GanttContent['bring']>[string]

type GroupSum = {
  id: string
  label: string
  kind: 'under' | 'link'
  blocking: boolean
  count: number
  /** Tasks of the group the plan already has. */
  planned: number
}

/** One kind of asked task: its tracker and type, the tasks, and their groups added up. */
export type Block = {
  id: string
  title: string
  keys: Set<string>
  source: string
  groups: GroupSum[]
}

export function blocks(relations: Relations, asked: Task[], inPlan: (t: Task) => boolean): Block[] {
  const typeOf = new Map(asked.map((t) => [`${t.source}:${t.key}`, t.type_name || 'Task']))
  const out = new Map<string, Block>()
  for (const [source, found] of Object.entries(relations.sources)) {
    for (const { of, groups } of found) {
      const type = typeOf.get(`${source}:${of}`) ?? 'Task'
      const id = `${source}:${type.toLowerCase()}`
      const block = out.get(id) ?? { id, title: type, keys: new Set(), source, groups: [] }
      block.keys.add(of)
      for (const g of groups) {
        const planned = g.tasks.filter(inPlan).length
        const known = block.groups.find((x) => x.id === g.id)
        if (known) {
          known.count += g.count
          known.planned += planned
        } else block.groups.push({ ...g, planned })
      }
      out.set(id, block)
    }
  }
  return [...out.values()]
}

export type Choice = { ticked: Set<string>; lines: Set<string> }

/** The tasks the ticked groups bring, in the tracker's order: under groups first, then links. */
/** A block's choice as a rule of the plan: every group seen, ticked or not. */
export function toRule(block: Block, choice: Choice, deeper: boolean): Rule {
  return {
    groups: block.groups.slice(0, 10).map((g) => ({
      id: g.id,
      label: g.label.slice(0, 100),
      on: choice.ticked.has(g.id),
      ...(choice.lines.has(g.id) ? { line: true } : {}),
    })),
    ...(deeper ? { deeper: true } : {}),
  }
}

/** A rule as a choice; groups the rule does not know start as a new window would. */
export function fromRule(block: Block, rule: Rule | undefined): Choice {
  if (!rule) {
    const under = block.groups.some((g) => g.id === 'children')
      ? ['children']
      : block.groups.filter((g) => g.kind === 'under').map((g) => g.id)
    return {
      ticked: new Set(under),
      lines: new Set(block.groups.filter((g) => g.blocking).map((g) => g.id)),
    }
  }
  const known = new Map(rule.groups.map((g) => [g.id, g]))
  return {
    ticked: new Set(block.groups.filter((g) => known.get(g.id)?.on).map((g) => g.id)),
    lines: new Set(
      block.groups
        .filter((g) => (known.has(g.id) ? known.get(g.id)!.line : g.blocking))
        .map((g) => g.id),
    ),
  }
}

export function chosen(relations: Relations, list: Block[], choice: Record<string, Choice>) {
  const under: Brought[] = []
  const linked: Brought[] = []
  const tasks: Task[] = []
  const underTasks: Task[] = []
  for (const block of list) {
    const { ticked, lines } = choice[block.id]
    for (const { of, groups } of relations.sources[block.source] ?? []) {
      if (!block.keys.has(of)) continue
      for (const g of groups.filter((g) => ticked.has(g.id))) {
        for (const task of g.tasks) {
          tasks.push(task)
          if (g.kind === 'under') {
            under.push({ key: task.key, source: task.source, of })
            underTasks.push(task)
          } else {
            const link = g.id.endsWith(':in') || g.id.endsWith('blocked_by') ? 'in' : 'out'
            linked.push({ key: task.key, source: task.source, of, link, line: lines.has(g.id) })
          }
        }
      }
    }
  }
  return { items: [...under, ...linked], under, linked, tasks, underTasks }
}

/** Landing order: children, the level under them, then linked tasks, so a task both under a
 * child and linked lands in its branch. */
export const inOrder = (
  first: { under: Brought[]; linked: Brought[] },
  second: { items: Brought[] },
) => [...first.under, ...second.items, ...first.linked]

/** What sits under the brought tasks themselves: one more level, children and sub-tasks. */
export function below(next: Relations | undefined) {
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
 * Asks which tasks under or linked to the given ones to bring into the Gantt (spec 059): right
 * after they were added, or for one row from its menu. `preview` lands a choice without writing,
 * so the button says what the plan gets.
 */
export function BringWindow({
  relations,
  asked,
  later = false,
  only,
  rules = {},
  inPlan,
  preview,
  onBring,
  onClose,
}: {
  relations: Relations
  asked: Task[]
  /** Opened from a row's menu, for a task planned before, not right after adding it. */
  later?: boolean
  /** Blocks to ask about; the others were brought by their rule. */
  only?: Set<string>
  /** The plan's rules, by block: they preset the choice and the remember box. */
  rules?: Record<string, Rule>
  inPlan: (task: Task) => boolean
  preview: (items: Brought[]) => { rows: number; lines: number; already: number; left: number }
  /** `remember` holds a rule per block, or null to drop one. */
  onBring: (items: Brought[], tasks: Task[], remember: Record<string, Rule | null>) => void
  onClose: () => void
}) {
  const list = blocks(relations, asked, inPlan).filter((b) => !only || only.has(b.id))
  const [choice, setChoice] = useState<Record<string, Choice>>(() =>
    Object.fromEntries(list.map((b) => [b.id, fromRule(b, rules[b.id])])),
  )
  const [remember, setRemember] = useState<Set<string>>(
    () => new Set(list.filter((b) => rules[b.id]).map((b) => b.id)),
  )
  const [deeper, setDeeper] = useState(() => list.some((b) => rules[b.id]?.deeper))
  const first = chosen(relations, list, choice)
  // The next level is asked only once its box is ticked, and again when the choice changes.
  const refs = first.underTasks.map((t) => ({ key: t.key, source: t.source }))
  const next = useQuery({
    queryKey: ['relations', refs],
    queryFn: () => getRelations(refs),
    enabled: deeper && refs.length > 0,
    staleTime: 60_000,
  })
  const second = deeper ? below(next.data) : { items: [], tasks: [] }
  const waiting = deeper && refs.length > 0 && next.isPending
  const items = inOrder(first, second)
  const counts = preview(items)
  const flip = (block: string, part: keyof Choice, group: string, on: boolean) =>
    setChoice((now) => {
      const set = new Set(now[block][part])
      if (on) set.add(group)
      else set.delete(group)
      return { ...now, [block]: { ...now[block], [part]: set } }
    })
  const hasUnder = list.some((b) => b.groups.some((g) => g.kind === 'under'))
  const action = counts.rows
    ? `Add ${counts.rows}`
    : counts.lines
      ? `Draw ${plural(counts.lines, 'line')}`
      : 'Add'

  return (
    <PopoverContent
      side="bottom"
      align="start"
      className="flex max-h-[70vh] w-96 flex-col gap-3 overflow-y-auto p-3 text-[13px]"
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
          {(['under', 'link'] as const).map((kind) => {
            const groups = block.groups.filter((g) => g.kind === kind)
            if (!groups.length) return null
            return (
              <div key={kind} className="flex flex-col gap-1">
                <div className="text-muted-foreground mt-1 text-[11px] font-medium tracking-wide uppercase">
                  {kind === 'under' ? 'Under it' : 'Linked'}
                </div>
                {groups.map((g) => (
                  <div key={g.id} className="flex flex-col gap-1">
                    <label className="flex items-center gap-2">
                      <Checkbox
                        checked={choice[block.id].ticked.has(g.id)}
                        onCheckedChange={(on) => flip(block.id, 'ticked', g.id, on === true)}
                      />
                      <span className="flex-1">{g.label}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {g.planned ? `${g.count - g.planned} new of ${g.count}` : g.count}
                      </span>
                    </label>
                    {kind === 'link' && choice[block.id].ticked.has(g.id) && (
                      <label className="text-muted-foreground flex items-center gap-2 pl-6">
                        <Checkbox
                          checked={choice[block.id].lines.has(g.id)}
                          onCheckedChange={(on) => flip(block.id, 'lines', g.id, on === true)}
                        />
                        <span>as dependency lines</span>
                      </label>
                    )}
                  </div>
                ))}
              </div>
            )
          })}
          {!later && (
            <label className="text-muted-foreground flex items-center gap-2 pt-1">
              <Checkbox
                checked={remember.has(block.id)}
                onCheckedChange={(on) =>
                  setRemember((now) => {
                    const next = new Set(now)
                    if (on === true) next.add(block.id)
                    else next.delete(block.id)
                    return next
                  })
                }
              />
              <span>Do the same for every {block.title} in this plan</span>
            </label>
          )}
        </div>
      ))}
      {hasUnder && (
        <label className="flex items-center gap-2 border-t pt-2.5">
          <Checkbox checked={deeper} onCheckedChange={(on) => setDeeper(on === true)} />
          <span className="flex-1">And what is under them too</span>
          <span className="text-muted-foreground tabular-nums">
            {!deeper ? '' : next.isError ? 'not available' : waiting ? '…' : second.items.length}
          </span>
        </label>
      )}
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
          {later ? 'Cancel' : 'Just the tasks'}
        </Button>
        <span className="flex-1" />
        <Button
          size="sm"
          disabled={(counts.rows === 0 && counts.lines === 0) || waiting}
          onClick={() =>
            onBring(
              items,
              [...first.tasks, ...second.tasks],
              Object.fromEntries(
                list
                  .filter((b) => !later && (remember.has(b.id) || rules[b.id]))
                  .map((b) => [b.id, remember.has(b.id) ? toRule(b, choice[b.id], deeper) : null]),
              ),
            )
          }
        >
          {action}
        </Button>
      </div>
    </PopoverContent>
  )
}

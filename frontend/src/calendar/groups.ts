import type { Task } from '@/api/tasks'
import { isOpaqueKey } from '@/sources/registry'

/** Tasks of one project, or of a whole tracker that has no projects here. */
export type Project = { id: string; name: string; count: number }
export type Tracker = { source: string; count: number; projects: Project[] }

/**
 * What the key already says of a task's project: a Jira project, a GitHub repository, a Linear
 * team. A task whose key is a bare id has none: the name of its list is private, and what is
 * switched off is saved on a board others read.
 */
function projectOf({ source, key }: Task): { id: string; name: string } | null {
  if (isOpaqueKey(source)) return null
  const path = source === 'github' ? key.split('#')[0] : key.slice(0, key.lastIndexOf('-'))
  if (!path) return null
  // A Linear key starts with its workspace: `acme/ENG-12`.
  return { id: `${source}:${path}`, name: source === 'linear' ? path.replace(/^.*\//, '') : path }
}

export function isOff(task: Task, off: string[]) {
  const project = projectOf(task)
  return off.includes(task.source) || (project !== null && off.includes(project.id))
}

export function trackersOf(tasks: Task[]): Tracker[] {
  const trackers = new Map<string, { count: number; projects: Map<string, Project> }>()
  for (const task of tasks) {
    const tracker = trackers.get(task.source) ?? { count: 0, projects: new Map() }
    trackers.set(task.source, tracker)
    tracker.count++
    const project = projectOf(task)
    if (!project) continue
    const count = (tracker.projects.get(project.id)?.count ?? 0) + 1
    tracker.projects.set(project.id, { ...project, count })
  }
  return [...trackers]
    .map(([source, { count, projects }]) => ({
      source,
      count,
      projects: [...projects.values()].sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.source.localeCompare(b.source))
}

/** Rows of the list that can be on or off: projects, and trackers without any. */
const idsOf = ({ source, projects }: Tracker) =>
  projects.length ? projects.map((p) => p.id) : [source]

export function shownCount(trackers: Tracker[], off: string[]) {
  const ids = trackers.flatMap((t) => (off.includes(t.source) ? [] : idsOf(t)))
  return {
    shown: ids.filter((id) => !off.includes(id)).length,
    all: trackers.flatMap(idsOf).length,
  }
}

/** The whole tracker on or off, whatever its projects were. */
export function switchTracker({ source }: Tracker, off: string[], on: boolean) {
  const rest = off.filter((id) => id !== source && !id.startsWith(`${source}:`))
  return on ? rest : [...rest, source]
}

export function switchProject(tracker: Tracker, id: string, off: string[], on: boolean) {
  if (!on) return [...off.filter((other) => other !== id), id]
  // One project back from a tracker that is off leaves the others off, by name.
  const others = off.includes(tracker.source) ? tracker.projects.map((p) => p.id) : []
  return [...new Set([...off.filter((o) => o !== tracker.source), ...others])].filter(
    (other) => other !== id,
  )
}

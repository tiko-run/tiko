import { createContext, useContext } from 'react'
import {
  Bookmark,
  Bug,
  CircleCheck,
  CircleDot,
  Compass,
  FileText,
  Flag,
  FlaskConical,
  Gem,
  GitPullRequest,
  Layers,
  Lightbulb,
  ListTree,
  Puzzle,
  Rocket,
  Shield,
  Sparkles,
  SquareCheck,
  Star,
  Target,
  TrendingUp,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { Task } from '@/api/tasks'
import { cn } from '@/lib/utils'

/** Icons an admin can give a task type; the names are what Settings stores. */
export const ICONS: Record<string, LucideIcon> = {
  'square-check': SquareCheck,
  bookmark: Bookmark,
  bug: Bug,
  layers: Layers,
  'list-tree': ListTree,
  'circle-dot': CircleDot,
  'circle-check': CircleCheck,
  'git-pull-request': GitPullRequest,
  lightbulb: Lightbulb,
  'flask-conical': FlaskConical,
  target: Target,
  flag: Flag,
  rocket: Rocket,
  star: Star,
  zap: Zap,
  shield: Shield,
  wrench: Wrench,
  'file-text': FileText,
  users: Users,
  compass: Compass,
  gem: Gem,
  puzzle: Puzzle,
  sparkles: Sparkles,
  'trending-up': TrendingUp,
}

const TYPE_ICONS: Record<string, LucideIcon> = {
  bug: Bug,
  story: Bookmark,
  task: SquareCheck,
  epic: Layers,
  'sub-task': ListTree,
  subtask: ListTree,
  'sub-issue': ListTree,
  issue: CircleDot,
  'pull request': GitPullRequest,
}

/** The instance's own icons by lowercased type name, from Settings → Task source. */
export const TypeIconsContext = createContext<Record<string, string>>({})

// Own keys only: a type or a saved icon named like `constructor` must not find Object's.
const own = <T,>(map: Record<string, T>, key: string | undefined) =>
  key !== undefined && Object.hasOwn(map, key) ? map[key] : undefined

/** The icon of a catalog name, or undefined for a name it does not have. */
export const iconNamed = (name: string | undefined) => own(ICONS, name)

export function typeIcon(typeName: string, chosen: Record<string, string>): LucideIcon {
  const name = typeName.toLowerCase()
  return iconNamed(own(chosen, name)) ?? own(TYPE_ICONS, name) ?? CircleCheck
}

export function TypeIcon({ typeName }: { typeName: string }) {
  const Icon = typeIcon(typeName, useContext(TypeIconsContext))
  return <Icon aria-label={typeName || 'Issue'} className="size-3.5 shrink-0" strokeWidth={1.75} />
}

const DOT = {
  new: 'bg-status-new-dot',
  indeterminate: 'bg-status-progress-dot',
  done: 'bg-status-done-dot',
}

/** The status as the tracker names it, with a dot in the color of its category. */
export function StatusLozenge({ task }: { task: Task }) {
  return (
    <span className="inline-block text-caption leading-4 font-medium whitespace-nowrap">
      <span
        aria-hidden
        className={cn(
          'mr-1 inline-block size-2 rounded-full transition-colors duration-(--motion-slow)',
          DOT[task.status_category],
        )}
      />
      {task.status_name}
    </span>
  )
}

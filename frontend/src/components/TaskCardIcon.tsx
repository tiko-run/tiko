import { createLucideIcon } from 'lucide-react'

/** A task card as the board draws it: the status dot and two lines of a title. */
export const TaskCardIcon = createLucideIcon('task-card', [
  ['rect', { x: '2.5', y: '6', width: '19', height: '12', rx: '2.5', key: 'card' }],
  ['circle', { cx: '7', cy: '12', r: '1.25', fill: 'currentColor', key: 'dot' }],
  ['path', { d: 'M11 10.5h7', key: 'first' }],
  ['path', { d: 'M11 13.5h4.5', key: 'second' }],
])

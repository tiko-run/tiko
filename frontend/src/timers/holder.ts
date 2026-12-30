import type { ModuleData, TaskCardData } from '@/canvas/types'
import { isOpaqueKey } from '@/sources/registry'

// Apart from `attach.ts`: Home names holders too, and is drawn on the server, where the canvas
// and its modules cannot load.
export type Named = { type?: string; data: unknown }

/** How a timer names its element: "DEMO-1", "a sticky note", a module's title. */
export function nameHolder(
  node: Named,
  moduleName: (kind: string) => string | undefined,
): string | undefined {
  switch (node.type) {
    case 'task_card': {
      const { key, source } = node.data as TaskCardData
      return isOpaqueKey(source) ? 'a task' : key
    }
    case 'sticky':
      return 'a sticky note'
    case 'shape':
      return 'a shape'
    case 'text':
      return 'a text'
    case 'code':
      return 'a code block'
    case 'image':
      return 'an image'
    case 'module': {
      const { kind, title } = node.data as ModuleData
      return title || moduleName(kind) || 'a module'
    }
  }
  return undefined
}

import { useReactFlow, type Viewport } from '@xyflow/react'
import { Link } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { Task } from '@/api/tasks'
import { useFit } from '@/canvas/fit-view'
import { flyTo, reducedMotion, rememberView } from '@/canvas/fly'
import type { AppEdge, AppNode } from '@/canvas/types'
import { followBoardLink, isHere, parseBoardLink } from '@/lib/board-links'
import { useShortcut } from '@/lib/shortcuts'
import { useCommandList, type Command } from './commands'
import { buildIndex, type Entry } from './index'
import {
  COMMANDS_PREFIX,
  searchPrefix,
  setSearchHits,
  setSearchOpen,
  useSearchOpen,
} from './palette'
import { pushRecent, readRecent } from './recent'
import { SearchPalette } from './SearchPalette'

// A preview never zooms out further than this, so the element stays readable.
const PREVIEW_MIN_ZOOM = 0.5

// Centers previews in the free space under the palette instead of behind it.
function belowPalette() {
  const palette = document.querySelector('[data-slot="dialog-content"]')
  if (!palette) return 0
  const free = (palette.getBoundingClientRect().bottom + window.innerHeight) / 2
  return free - window.innerHeight / 2
}

const firstLine = (text: string) => text.trim().split('\n', 1)[0]

type Props = {
  boardId: string
  nodes: AppNode[]
  edges: AppEdge[]
  tasks: Record<string, Task>
  /** Moves the board to a node, selects only it and flashes it. */
  onJump: (id: string) => void
  /** Selects exactly these nodes and arrows. */
  onSelect: (ids: string[]) => void
}

export function BoardSearch({ boardId, nodes, edges, tasks, onJump, onSelect }: Props) {
  const open = useSearchOpen()
  const commands = useCommandList()
  const flow = useReactFlow()
  const fit = useFit()
  useShortcut('search', () => setSearchOpen(true))
  useShortcut('commands', () => setSearchOpen(true, COMMANDS_PREFIX))
  // Built only while the palette is open, so editing the board costs nothing extra.
  const index = useMemo(
    () => (open ? buildIndex(nodes, tasks, edges) : []),
    [open, nodes, tasks, edges],
  )
  const recent = useMemo(() => (open ? readRecent(boardId) : []), [open, boardId])
  // Where the board was when the palette opened, while a preview has moved it away.
  const before = useRef<Viewport | null>(null)
  const opened = useRef<Viewport | null>(null)

  useEffect(() => {
    if (open) opened.current = flow.getViewport()
    else setSearchHits(null)
  }, [open, flow])
  useEffect(() => () => setSearchHits(null), [])

  const preview = useCallback(
    (entry: Entry) => {
      before.current ??= opened.current
      flyTo(flow, entry.target, {
        flash: false,
        minZoom: PREVIEW_MIN_ZOOM,
        offsetY: belowPalette(),
      })
    },
    [flow],
  )

  const linkFor = useCallback(
    (text: string): Command | null => {
      const link = parseBoardLink(text)
      if (!link) return null
      const here = isHere(link)
      if (here && !link.element) return null
      const entry = here && index.find((e) => e.target === link.element)
      const name = commands.find((c) => c.id === `board:${link.board}`)?.title
      const title = here
        ? `Go to ${entry && entry.text.trim() ? `"${firstLine(entry.text)}"` : 'the linked element'}`
        : (name ?? 'Go to the linked board')
      return {
        id: 'link',
        title,
        group: here ? 'Commands' : 'Boards',
        Icon: Link,
        run: () => followBoardLink(link),
      }
    },
    [index, commands],
  )

  const finish = () => {
    before.current = null
    setSearchOpen(false)
  }

  // Closing without a choice puts the board back where it was before the previews.
  const onOpenChange = (next: boolean) => {
    if (next) return setSearchOpen(true)
    const back = before.current
    finish()
    if (back) void flow.setViewport(back, { duration: reducedMotion() ? 0 : 300 })
  }

  // Runs after the palette is gone, so a dialog the command opens takes the focus.
  const run = (command: Command) => {
    const back = before.current
    finish()
    // A followed link remembers the view it leaves: the person's own, not a preview.
    if (command.id === 'link' && back) void flow.setViewport(back)
    setTimeout(command.run, 0)
  }

  // A jump keeps the view the palette opened over, so "Back" returns there, not to a preview.
  const leave = () => {
    if (opened.current) rememberView(opened.current)
    finish()
  }

  const choose = (entry: Entry) => {
    leave()
    pushRecent(boardId, entry.id)
    onJump(entry.target)
  }

  const selectAll = (ids: string[]) => {
    leave()
    onSelect(ids)
    // An arrow is fitted by its two ends.
    const ends = ids.flatMap((id) => {
      const edge = flow.getEdge(id)
      return edge ? [edge.source, edge.target] : [id]
    })
    fit({ nodes: [...new Set(ends)], padding: 0.2, maxZoom: 1 })
  }

  return (
    <SearchPalette
      open={open}
      onOpenChange={onOpenChange}
      index={index}
      recent={recent}
      initialText={searchPrefix()}
      onChoose={choose}
      commands={commands}
      onRun={run}
      linkFor={linkFor}
      onPreview={preview}
      onTargets={setSearchHits}
      onSelectAll={selectAll}
    />
  )
}

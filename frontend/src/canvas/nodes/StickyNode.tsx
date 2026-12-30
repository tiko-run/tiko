import { type NodeProps } from '@xyflow/react'
import { MIN_SIZE } from '@/canvas/min-size'
import { Resizer } from '@/canvas/nodes/Resizer'
import { Rotator, turned, useTurnedHandles } from '@/canvas/nodes/Rotator'
import { Ban } from 'lucide-react'
import { memo, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react'
import { fitFontSize, rememberFit, STICKY_FONT, STICKY_MAX_CHARS, wouldExceed } from '@/canvas/fit'
import { faded } from '@/canvas/selection-props'
import { EditableText } from '@/canvas/nodes/EditableText'
import { Handles } from '@/canvas/nodes/Handles'
import { Reactions } from '@/canvas/nodes/Reactions'
import type { StickyNode as StickyNodeType } from '@/canvas/types'
import { Pile, STACK } from '@/canvas/stack'
import { useArrival } from '@/canvas/arrive'
import { cn } from '@/lib/utils'
import { ReadOnlyContext, useReadOnly } from '@/canvas/readonly'
import { useInVote } from '@/voting/useVoting'
import { VoteControl } from '@/voting/VoteControl'

const TEXT = 'sticky-text'

function StickyNodeView({ id, data, selected, width, height }: NodeProps<StickyNodeType>) {
  const boardReadOnly = useContext(ReadOnlyContext)
  // An element in a running vote keeps its text and look until the end.
  const inVote = useInVote(id)
  const readOnly = useReadOnly() || inVote
  const box = useRef<HTMLDivElement>(null)
  const largest = data.font ?? STICKY_FONT
  const [fontSize, setFontSize] = useState(largest)
  // Bumped on every blocked edit so the sign's animation restarts.
  const [blocked, setBlocked] = useState(0)

  // Measured on the live element, shown or edited, so the text never leaves the note.
  const fit = useCallback(() => {
    const root = box.current
    const text = root?.querySelector<HTMLElement>(`.${TEXT}`)
    if (!root || !text) return
    const size = fitFontSize((candidate) => {
      root.style.fontSize = `${candidate}px`
      return text.scrollHeight <= text.clientHeight + 1
    }, largest)
    root.style.fontSize = `${size}px`
    setFontSize(size)
    rememberFit(data, size)
  }, [largest, data])

  // Bold text is wider, so it takes another fit.
  useLayoutEffect(fit, [fit, data.text, data.markdown, data.bold, width, height])

  useTurnedHandles(id, data.rotation)
  useArrival(id, box)

  const block = useCallback(() => setBlocked((n) => n + 1), [])

  return (
    <ReadOnlyContext.Provider value={boardReadOnly || inVote}>
      <div
        className={cn('relative h-full w-full', data.stack && STACK)}
        style={turned(data.rotation)}
      >
        <Resizer
          isVisible={selected && !readOnly}
          rotation={data.rotation}
          minWidth={MIN_SIZE.sticky.width}
          minHeight={MIN_SIZE.sticky.height}
        />
        {data.stack && <Pile color={data.color} opacity={data.opacity} />}
        <div
          ref={box}
          data-text-align={data.align}
          data-text-valign={data.valign}
          title={data.stack && !boardReadOnly ? 'Drag to take a note' : undefined}
          className={cn(
            'lifts relative h-full w-full rounded-md p-3 leading-[1.35]',
            selected && 'outline-primary outline-1',
          )}
          style={{
            background: faded(`var(--sticky-${data.color})`, data.opacity),
            color: faded('var(--sticky-foreground)', data.opacity),
            ['--link' as string]: faded('var(--sticky-link)', data.opacity),
            fontSize,
            fontWeight: data.bold ? 600 : undefined,
          }}
          onInput={fit}
          onFocus={fit}
          onBeforeInput={(event) => {
            const field = event.target
            const added = (event.nativeEvent as InputEvent).data?.length ?? 1
            if (field instanceof HTMLTextAreaElement && wouldExceed(field, added)) block()
          }}
          onPaste={(event) => {
            const field = event.target
            const added = event.clipboardData.getData('text/plain').length
            if (field instanceof HTMLTextAreaElement && wouldExceed(field, added)) block()
          }}
        >
          <EditableText
            nodeId={id}
            value={data.text}
            field="text"
            markdown={data.markdown ?? null}
            onEdit={fit}
            onLimit={block}
            maxLength={STICKY_MAX_CHARS}
            placeholder="Note"
            onSwap={fit}
            className={cn(TEXT, 'h-full overflow-hidden')}
          />
          {blocked > 0 && (
            <Ban
              key={blocked}
              aria-hidden
              className="sticky-blocked pointer-events-none absolute inset-0 m-auto size-3/5"
            />
          )}
        </div>
        <Reactions id={id} data={data} />
        <VoteControl id={id} />
        {/* Last, so the element never covers its turning spots. */}
        <Rotator id={id} rotation={data.rotation} isVisible={selected && !readOnly} />
        <Handles />
      </div>
    </ReadOnlyContext.Provider>
  )
}

export const StickyNode = memo(StickyNodeView)

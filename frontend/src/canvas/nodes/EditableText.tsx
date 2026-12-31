import { useReactFlow } from '@xyflow/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { takeFresh } from '@/canvas/editing'
import { cn } from '@/lib/utils'
import { LinkedText } from '@/canvas/nodes/LinkedText'
import { MarkedText } from '@/canvas/nodes/MarkedText'
import { useReadOnly } from '@/canvas/readonly'
import { loadRichEditor, richEditor } from '@/canvas/text-editing'
import { useLockedOut } from '@/canvas/useLockedOut'
import { formattedLines, type Line } from '@/lib/marks'
import { ERROR_MS } from '@/lib/toast'

type Props = {
  nodeId: string
  value: string
  field: 'text' | 'title'
  /** The words with marks; an element that gives it takes looks, links and lists. */
  markdown?: string | null
  maxLength: number
  placeholder: string
  singleLine?: boolean
  /** False for a second field of an element, so the element's main field takes its first edit. */
  startFresh?: boolean
  /** Runs once the editor has opened or closed: the two show an address at different lengths. */
  onSwap?: () => void
  /** Runs on every change while a formatted text is edited, and when it hits its limit. */
  onEdit?: () => void
  onLimit?: () => void
  className?: string
}

/** Words without marks as lines: a sign in them is a sign. */
const plainLines = (text: string): Line[] =>
  text.split('\n').map((line) => ({ spans: line ? [{ text: line }] : [] }))

/** Text shown as is; double-click to edit, blur or Escape to finish. */
export function EditableText({
  nodeId,
  value,
  field,
  markdown,
  maxLength,
  placeholder,
  singleLine,
  startFresh = true,
  onSwap,
  onEdit,
  onLimit,
  className,
}: Props) {
  const { updateNodeData } = useReactFlow()
  const readOnly = useReadOnly()
  const rich = markdown !== undefined
  // Until the editor has loaded, plain words open the plain field.
  const kind = () => (rich && richEditor() ? 'rich' : 'plain')
  const [editing, setEditing] = useState<'plain' | 'rich' | false>(() =>
    startFresh && takeFresh(nodeId) ? kind() : false,
  )
  const marked = useMemo(
    () => (rich ? formattedLines(value, markdown ?? undefined) : null),
    [rich, value, markdown],
  )
  const [draft, setDraft] = useState(value)
  // The text editing started from: a draft equal to it changed nothing, though someone else may
  // have changed the stored text meanwhile.
  const [base, setBase] = useState(value)
  useLayoutEffect(() => onSwap?.(), [editing, onSwap])
  useLockedOut(
    editing === 'plain',
    draft,
    () => draft !== base,
    () => setEditing(false),
  )

  const start = () => {
    if (readOnly) return
    if (marked && !richEditor()) {
      // The plain field would drop the marks.
      loadRichEditor().then(
        () => setEditing('rich'),
        () =>
          toast.error('The editor did not load', {
            description: 'A new version of tiko may be out. Reload the page to edit this text.',
            duration: ERROR_MS,
          }),
      )
      return
    }
    setDraft(value)
    setBase(value)
    setEditing(kind())
  }
  const finish = () => {
    setEditing(false)
    if (draft !== base && draft !== value)
      updateNodeData(nodeId, { [field]: draft, ...(rich && { markdown: undefined }) })
  }

  // Far zoom, or someone hiding the frame, unmounts the field without a blur; the draft is kept.
  const open = useRef({ editing, finish })
  useEffect(() => {
    open.current = { editing, finish }
  })
  useEffect(
    () => () => {
      if (open.current.editing === 'plain') open.current.finish()
    },
    [],
  )

  if (!editing) {
    return (
      <div
        onDoubleClick={start}
        title={singleLine && value ? value : undefined}
        className={cn(
          !singleLine && 'break-words whitespace-pre-wrap',
          !value && 'opacity-50',
          className,
        )}
      >
        {field === 'text' && value ? (
          // One box: a shape centers what it holds, and pieces of a text are not to be spread.
          <div className="max-w-full min-w-0">
            {marked ? <MarkedText lines={marked} /> : <LinkedText text={value} />}
          </div>
        ) : (
          value || placeholder
        )}
      </div>
    )
  }

  const Rich = editing === 'rich' ? richEditor()?.RichEditor : undefined
  if (Rich) {
    return (
      <Rich
        id={nodeId}
        lines={marked ?? plainLines(value)}
        maxLength={maxLength}
        placeholder={placeholder}
        className={className}
        onWrite={(next) => updateNodeData(nodeId, next)}
        onClose={() => setEditing(false)}
        onChange={onEdit}
        onLimit={onLimit}
      />
    )
  }

  const shared = {
    value: draft,
    maxLength,
    autoFocus: true,
    placeholder,
    'aria-label': placeholder,
    onBlur: finish,
    onFocus: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      event.currentTarget.select(),
    // nodrag and nowheel let the field take mouse input instead of the canvas.
    className: cn('nodrag nowheel w-full resize-none bg-transparent outline-none', className),
  }
  return singleLine ? (
    <input
      {...shared}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
      }}
    />
  ) : (
    <textarea
      {...shared}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.currentTarget.blur()
      }}
      className={cn(shared.className, 'field-sizing-content h-full')}
    />
  )
}

import { useState, type ComponentProps } from 'react'
import { readDate, showDate } from '@/components/days'
import { Input } from '@/components/ui/input'
import { today } from '@/modules/gantt/timeline'

type Props = Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> & {
  /** An ISO date, or empty. */
  value: string
  /** Empty while what is typed is not a date yet. */
  onChange: (iso: string) => void
}

/** A date typed in words or numbers and shown as "Jan 5, 2027"; a calendar goes beside it. */
export function DateInput({ value, onChange, onBlur, ...props }: Props) {
  // Null while not typing. It holds only for the value it gave: a day picked in the calendar, or a
  // form cleared after it was sent, shows at once.
  const [typed, setTyped] = useState<{ text: string; value: string } | null>(null)
  const draft = typed?.value === value ? typed.text : null
  const unread = draft !== null && draft.trim() !== '' && !value
  return (
    <Input
      placeholder="Jan 5, 2027"
      autoComplete="off"
      spellCheck={false}
      {...props}
      type="text"
      value={value && draft === null ? showDate(value) : (draft ?? '')}
      aria-invalid={unread || undefined}
      onChange={(event) => {
        const text = event.target.value
        const iso = readDate(text, today()) ?? ''
        setTyped({ text, value: iso })
        onChange(iso)
      }}
      onBlur={(event) => {
        // What could not be read stays to be fixed.
        if (!unread) setTyped(null)
        onBlur?.(event)
      }}
    />
  )
}

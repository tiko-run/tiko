import { Minus, Plus } from 'lucide-react'
import { useState, type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'min' | 'max' | 'type'> & {
  /** Absent when several things have different numbers; `placeholder` says so. */
  value?: number
  onChange: (value: number) => void
  min: number
  max: number
  /** What the buttons change: "Less focus", "More focus". */
  name: string
  unit?: string
}

const BUTTON =
  'text-muted-foreground hover:text-foreground hover:bg-foreground/7 grid h-full w-6 shrink-0 place-items-center disabled:pointer-events-none disabled:opacity-40'

/** A whole number to type or step by one; only a number within the limits is taken. */
export function NumberField({
  value,
  onChange,
  min,
  max,
  name,
  unit,
  className,
  ...props
}: Props) {
  // Null while not typing.
  const [draft, setDraft] = useState<string | null>(null)
  const step = (by: number) => {
    setDraft(null)
    onChange(Math.min(Math.max((value ?? min) + by, min), max))
  }
  return (
    <div
      className={cn(
        'border-input focus-within:border-ring dark:bg-input/30 inline-flex h-8 w-24 shrink-0 items-center overflow-hidden rounded-lg border text-ui',
        className,
      )}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Less ${name}`}
        disabled={value !== undefined && value <= min}
        onClick={() => step(-1)}
        className={BUTTON}
      >
        <Minus className="size-3" strokeWidth={1.75} />
      </button>
      <span className="flex min-w-0 flex-1 items-center justify-center gap-1">
        <input
          {...props}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          role="spinbutton"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={value !== undefined && unit ? `${value} ${unit}` : undefined}
          value={draft ?? value ?? ''}
          onChange={(event) => {
            const text = event.target.value.trim()
            setDraft(text)
            const next = Number(text)
            // "12.5" is no whole number: not taken, and never read as 125.
            if (/^\d+$/.test(text) && next >= min && next <= max) onChange(next)
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              step(event.key === 'ArrowUp' ? 1 : -1)
            }
            if (event.key === 'Enter') setDraft(null)
          }}
          className={cn(
            'placeholder:text-muted-foreground min-w-0 bg-transparent tabular-nums outline-none',
            unit ? 'w-5 text-right' : 'w-full text-center',
          )}
        />
        {unit && <span className="text-muted-foreground">{unit}</span>}
      </span>
      <button
        type="button"
        tabIndex={-1}
        aria-label={`More ${name}`}
        disabled={value !== undefined && value >= max}
        onClick={() => step(1)}
        className={BUTTON}
      >
        <Plus className="size-3" strokeWidth={1.75} />
      </button>
    </div>
  )
}

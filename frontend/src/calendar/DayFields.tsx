import { useId } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** Two ISO dates, both ends included; a field being typed in can be empty. */
export type Range = { start: string; end: string }

type Props = { value: Range; onChange: (next: Range) => void }

/** A first and a last day to type or pick. */
export function DayFields({ value, onChange }: Props) {
  const id = useId()
  return (['start', 'end'] as const).map((field) => (
    <div key={field} className="flex min-w-0 flex-1 flex-col gap-1">
      <Label htmlFor={`${id}-${field}`} className="text-[13px] capitalize">
        {field}
      </Label>
      <Input
        id={`${id}-${field}`}
        type="date"
        value={value[field]}
        onChange={(event) => onChange({ ...value, [field]: event.target.value })}
      />
    </div>
  ))
}

import { CheckIcon, ChevronDown } from 'lucide-react'
import { Select as SelectPrimitive } from 'radix-ui'
import { cn } from '@/lib/utils'

type Props = {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  /** Bare, where the place around draws the field itself, like a table cell. */
  bare?: boolean
  className?: string
  style?: React.CSSProperties
}

// Radix keeps the empty value for "nothing is picked".
const NONE = ' none'
const inside = (value: string) => value || NONE

/** One of a list, in a menu that looks like every other menu; typing jumps to an option. */
export function Select({ label, value, options, onChange, bare, className, style }: Props) {
  return (
    <SelectPrimitive.Root
      value={inside(value)}
      onValueChange={(next) => onChange(next === NONE ? '' : next)}
    >
      <SelectPrimitive.Trigger
        aria-label={label}
        style={style}
        className={cn(
          !bare &&
            'border-input focus-visible:border-ring data-[state=open]:border-ring dark:bg-input/30 flex h-8 w-full min-w-0 items-center justify-between gap-2 rounded-lg border pr-2 pl-2.5 text-left text-ui outline-none [&>span]:truncate',
          className,
        )}
      >
        <SelectPrimitive.Value>
          {options.find((option) => option.value === value)?.label}
        </SelectPrimitive.Value>
        {!bare && (
          <ChevronDown className="text-muted-foreground size-3.5 shrink-0" strokeWidth={1.75} />
        )}
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) origin-(--radix-select-content-transform-origin) overflow-hidden surface-overlay motion-overlay"
        >
          <SelectPrimitive.Viewport className="max-h-72 p-1">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value}
                value={inside(option.value)}
                className="focus:bg-accent focus:text-accent-foreground relative flex min-h-7 cursor-default items-center rounded-md py-1.5 pr-8 pl-2 text-ui outline-hidden select-none"
              >
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-2">
                  <CheckIcon className="size-4" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}

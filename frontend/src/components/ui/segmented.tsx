import { RadioGroup as RadioGroupPrimitive } from 'radix-ui'
import { useLayoutEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Option = { value: string; label: string; icon?: ReactNode }

type Props = Omit<ComponentProps<typeof RadioGroupPrimitive.Root>, 'children'> & {
  options: Option[]
  /** As wide as its place, the choices sharing it. */
  fill?: boolean
}

/** A few choices side by side, one of them on: the plate slides to it. Radio buttons underneath. */
export function Segmented({ options, value, fill, className, ...props }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const plate = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const group = root.current
    if (!group) return
    const place = () => {
      const on = group.querySelector<HTMLElement>('[data-state="checked"]')
      if (!on || !plate.current) return
      plate.current.style.width = `${on.offsetWidth}px`
      plate.current.style.transform = `translateX(${on.offsetLeft}px)`
    }
    place()
    // Fonts and a narrower window change where the choices are.
    const observer = new ResizeObserver(place)
    observer.observe(group)
    return () => observer.disconnect()
  }, [value, options.length])
  return (
    <RadioGroupPrimitive.Root
      ref={root}
      value={value}
      className={cn(
        'bg-foreground/7 relative inline-flex shrink-0 rounded-lg p-0.5 data-disabled:opacity-50',
        fill && 'flex w-full',
        className,
      )}
      {...props}
    >
      <span
        ref={plate}
        aria-hidden
        className="bg-card border-(--edge) shadow-raised absolute top-0.5 left-0 h-7 rounded-md border bg-clip-padding transition-[transform,width] duration-(--motion-base) motion-reduce:transition-none"
      />
      {options.map(({ value: option, label, icon }) => (
        <RadioGroupPrimitive.Item
          key={option}
          value={option}
          aria-label={label}
          className={cn(
            'text-muted-foreground hover:text-foreground data-[state=checked]:text-foreground relative z-1 flex h-7 items-center gap-1.5 rounded-md px-2.5 text-ui font-medium whitespace-nowrap outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none [&_svg]:size-4',
            fill && 'flex-auto justify-center px-1.5',
          )}
        >
          {icon}
          {label}
        </RadioGroupPrimitive.Item>
      ))}
    </RadioGroupPrimitive.Root>
  )
}

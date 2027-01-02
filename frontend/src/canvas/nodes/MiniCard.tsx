import type { ComponentProps } from 'react'
import { PopoverContent } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { isWritable } from '@/sources/registry'

type Props = { source: string } & ComponentProps<typeof PopoverContent>

/** The popover of a task's mini-card: wider for a task with fields to change. */
export function MiniCard({ source, className, ...props }: Props) {
  return (
    <PopoverContent
      align="start"
      className={cn(isWritable(source) ? 'w-88' : 'w-80', 'p-3', className)}
      onOpenAutoFocus={(event) => {
        if (!isWritable(source)) return
        // The first thing to focus is the title, and the next key would be typed into it.
        event.preventDefault()
        ;(event.currentTarget as HTMLElement).focus()
      }}
      {...props}
    />
  )
}

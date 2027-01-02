import type { ReactNode } from 'react'
import { Emblem } from '@/components/Emblem'
import { cn } from '@/lib/utils'

/** The card every page before Home is on: signing in, an invite, a workspace that is gone. */
export function DoorCard({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex overflow-y-auto p-3">
      <div
        className={cn(
          'surface-overlay m-auto flex w-full max-w-94 flex-col gap-4 rounded-dialog p-7',
          className,
        )}
      >
        <p className="flex items-center gap-2 text-heading font-semibold tracking-[-0.03em]">
          <Emblem className="size-6" />
          tiko
        </p>
        {children}
      </div>
    </div>
  )
}

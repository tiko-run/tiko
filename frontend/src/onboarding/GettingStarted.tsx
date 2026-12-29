import { Check, Circle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LABELS, type GettingStartedState } from '@/onboarding/useGettingStarted'
import { cn } from '@/lib/utils'

/** The things to try, at the top of Help. */
export function GettingStarted({ items, isDone, done, showMe, hide }: GettingStartedState) {
  return (
    <section className="flex flex-col gap-2 border-b pb-3">
      <div className="flex items-baseline justify-between">
        <h2 className="text-body font-semibold">Getting started</h2>
        <span className="text-muted-foreground flex items-baseline gap-1 text-caption tabular-nums">
          {done} of {items.length}
          <Button variant="ghost" size="xs" onClick={hide}>
            Hide
          </Button>
        </span>
      </div>
      <div className="bg-muted h-1 overflow-hidden rounded-full">
        <div
          className="bg-primary h-full rounded-full transition-[width] duration-(--motion-slow) motion-reduce:transition-none"
          style={{ width: `${(done / items.length) * 100}%` }}
        />
      </div>
      <ul className="-mx-1 flex flex-col" aria-label="Getting started">
        {items.map((item) => {
          const checked = isDone(item)
          return (
            <li key={item} className="flex min-h-8 items-center gap-2 px-1 text-ui">
              {checked ? (
                <Check className="text-primary size-4 shrink-0" strokeWidth={2} aria-hidden />
              ) : (
                <Circle
                  className="text-muted-foreground size-4 shrink-0"
                  strokeWidth={1.5}
                  aria-hidden
                />
              )}
              <span className={cn('flex-1', checked && 'text-muted-foreground line-through')}>
                {LABELS[item]}
                <span className="sr-only">{checked ? ', done' : ', not done yet'}</span>
              </span>
              {!checked && (
                <Button variant="ghost" size="xs" onClick={() => showMe(item)}>
                  Show me
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

import { useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

/** The look of a toolbar button: the tool in hand is ink on the knob, one with its menu open is lit. */
export function toolLook(inHand: boolean, open = false) {
  return {
    variant: open && !inHand ? ('secondary' as const) : ('ghost' as const),
    size: 'icon-lg' as const,
    'data-in-hand': inHand || undefined,
    className: cn(
      'relative',
      inHand &&
        'text-action-foreground hover:bg-transparent hover:text-action-foreground dark:hover:bg-transparent',
    ),
  }
}

/** The filled square under the tool in hand: it slides to the next one, so the eye follows. */
export function ToolKnob({ tool }: { tool: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const knob = ref.current
    const button = knob?.parentElement?.querySelector<HTMLElement>('[data-in-hand]')
    if (!knob) return
    knob.style.opacity = button ? '1' : '0'
    if (button) knob.style.transform = `translateX(${button.offsetLeft}px)`
  }, [tool])
  return (
    <span
      ref={ref}
      aria-hidden
      className="bg-action absolute left-0 size-9 rounded-lg transition-transform duration-(--motion-base) motion-reduce:transition-none"
    />
  )
}

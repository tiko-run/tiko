import { Component, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { WidgetDef, WidgetProps } from './widget'

type Props = {
  widget: WidgetDef
  kept: Record<string, unknown>
  onSettings: (next: Record<string, unknown>) => void
  className?: string
  /** In the header: no surface and no size of its own. */
  bare?: boolean
}

/** The place of a widget. Its size is the layout's, whatever is in it. */
export function Cell({ widget, kept, onSettings, className, bare = false }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  const Body = widget.Component as unknown as (props: WidgetProps<unknown>) => ReactNode
  const body = (width: number, height: number) => (
    <Guard title={widget.title}>
      <Body
        settings={widget.read(kept)}
        onSettings={onSettings as WidgetProps<unknown>['onSettings']}
        width={width}
        height={height}
      />
    </Guard>
  )
  if (bare) return body(0, 0)
  return (
    <section
      aria-label={widget.title}
      className={cn('surface-chrome relative min-h-0 overflow-hidden', className)}
    >
      <div ref={box} className="absolute inset-0 flex flex-col">
        {size && body(size.width, size.height)}
      </div>
    </section>
  )
}

/** A widget that breaks says so in its place, and the others go on. */
class Guard extends Component<{ title: string; children: ReactNode }, { broken: boolean }> {
  state = { broken: false }

  static getDerivedStateFromError() {
    return { broken: true }
  }

  render() {
    if (!this.state.broken) return this.props.children
    return (
      <p className="text-muted-foreground p-3.5 text-ui">
        {this.props.title} could not be shown. Close My day and open it again.
      </p>
    )
  }
}

import {
  useEffect,
  useImperativeHandle,
  useState,
  type ComponentProps,
  type CSSProperties,
  type Ref,
} from 'react'
import { OverlayScrollbars } from '@/components/OverlayScrollbars'
import { cn } from '@/lib/utils'

type Props = ComponentProps<'div'> & {
  /** The scrolling box inside: its size limit, padding and layout. */
  viewportClassName?: string
  viewportRef?: Ref<HTMLDivElement>
  /** Inline style of the frame, such as a fixed height. */
  frameStyle?: CSSProperties
  /** Content goes out softly at an edge that has more behind it. */
  fade?: boolean
}

/**
 * A scrolling area with thin bars drawn over the content, so no room is kept for them.
 * `className` sizes the frame; every other prop lands on the scrolling box.
 */
export function Scroller({
  className,
  viewportClassName,
  viewportRef,
  frameStyle,
  fade = false,
  children,
  ...rest
}: Props) {
  const [el, setEl] = useState<HTMLDivElement | null>(null)
  useImperativeHandle(viewportRef, () => el!, [el])
  // After every render: new children change what is behind the edges.
  useEffect(() => {
    if (!el || !fade) return
    const mark = () => {
      const below = el.scrollHeight - el.clientHeight - el.scrollTop
      el.toggleAttribute('data-more-above', el.scrollTop > 1)
      el.toggleAttribute('data-more-below', below > 1)
    }
    mark()
    const observer = new ResizeObserver(mark)
    observer.observe(el)
    el.addEventListener('scroll', mark, { passive: true })
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', mark)
    }
  })
  return (
    <div className={cn('relative flex min-h-0 flex-col', className)} style={frameStyle}>
      <div
        ref={setEl}
        {...rest}
        className={cn(
          'no-scrollbar min-h-0 flex-1 overflow-auto',
          fade && 'fade-edges',
          viewportClassName,
        )}
      >
        {children}
      </div>
      <OverlayScrollbars target={el} />
    </div>
  )
}

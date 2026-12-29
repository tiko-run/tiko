import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const WAIT_MS = 450
// Going along a row of buttons, the next one answers at once.
const WARM_MS = 300
const GAP = 6
const EDGE = 8
// On something this wide, such as a bar of a plan, the tip goes to the pointer.
const WIDE = 160

type Tip = { text: string; x: number; top: number; bottom: number }

/**
 * Every `title` in the app, drawn by us and not by the browser. The attribute is put aside while
 * its element is hovered, so the browser has nothing to show, and comes back after.
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let held: { el: HTMLElement; text: string } | null = null
    let timer = 0
    let hiddenAt = -Infinity
    let shown = false

    const hide = () => {
      clearTimeout(timer)
      if (shown) hiddenAt = performance.now()
      shown = false
      setTip(null)
    }
    const release = () => {
      hide()
      // React may have written a newer title meanwhile.
      if (held && !held.el.hasAttribute('title')) held.el.setAttribute('title', held.text)
      held = null
    }
    const take = (target: EventTarget | null, x?: number) => {
      const el = target instanceof Element ? target.closest<HTMLElement>('[title]') : null
      if (held?.el.contains(target as Node) && (!el || el === held.el || !held.el.contains(el))) {
        if (el === held.el) {
          held.text = el.title
          el.removeAttribute('title')
        }
        return
      }
      release()
      if (!el?.title) return
      held = { el, text: el.title }
      el.removeAttribute('title')
      const show = () => {
        if (!held || !el.isConnected) return
        const at = el.getBoundingClientRect()
        const middle = at.left + at.width / 2
        shown = true
        setTip({
          text: held.text,
          x: at.width > WIDE && x !== undefined ? x : middle,
          top: at.top,
          bottom: at.bottom,
        })
      }
      timer = window.setTimeout(show, performance.now() - hiddenAt < WARM_MS ? 0 : WAIT_MS)
    }

    const over = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' && !event.buttons) take(event.target, event.clientX)
    }
    const focus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches(':focus-visible'))
        take(event.target)
    }
    const on = { capture: true, passive: true } as const
    document.addEventListener('pointerover', over, on)
    document.documentElement.addEventListener('pointerleave', release, { passive: true })
    document.addEventListener('focusin', focus, on)
    document.addEventListener('focusout', release, on)
    document.addEventListener('pointerdown', hide, on)
    document.addEventListener('keydown', hide, on)
    document.addEventListener('wheel', hide, on)
    return () => {
      release()
      document.removeEventListener('pointerover', over, on)
      document.documentElement.removeEventListener('pointerleave', release)
      document.removeEventListener('focusin', focus, on)
      document.removeEventListener('focusout', release, on)
      document.removeEventListener('pointerdown', hide, on)
      document.removeEventListener('keydown', hide, on)
      document.removeEventListener('wheel', hide, on)
    }
  }, [])

  useLayoutEffect(() => {
    const el = box.current
    if (!el || !tip) return
    const { offsetWidth: width, offsetHeight: height } = el
    const left = Math.min(Math.max(tip.x - width / 2, EDGE), window.innerWidth - width - EDGE)
    const below = tip.bottom + GAP
    const top = below + height + EDGE <= window.innerHeight ? below : tip.top - GAP - height
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(top, EDGE))}px)`
  }, [tip])

  if (!tip) return null
  return createPortal(
    <div
      ref={box}
      role="tooltip"
      className="pointer-events-none fixed top-0 left-0 z-[60] w-max max-w-72 rounded-md bg-action px-2 py-1 text-caption whitespace-pre-line text-action-foreground motion-fade"
      data-state="open"
    >
      {tip.text}
    </div>,
    document.body,
  )
}

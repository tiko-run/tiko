import { useLayoutEffect, useSyncExternalStore, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { reducedMotion } from '@/canvas/fly'
import { goTo } from '@/lib/navigation'

const OPEN = { duration: 420, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)' }
const CLOSE = { duration: 320, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)' }

/**
 * A board opens out of its picture on Home and folds back into it. Both pages are live and lie on
 * each other while it plays, and only the clip of the board moves: a snapshot of the page, as view
 * transitions take, stands still for a moment and then jumps to the real one.
 */
type Move = { phase: 'still' | 'opening' | 'leaving'; board?: string; from?: DOMRect; src?: string }

let move: Move = { phase: 'still' }
const listeners = new Set<() => void>()

function set(next: Move) {
  move = next
  for (const listener of listeners) listener()
}

const read = () => move
const still: Move = { phase: 'still' }

export function useBoardMove() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    read,
    () => still,
  )
}

const pictureOf = (board: string) =>
  document.querySelector(`[data-board-picture="${CSS.escape(board)}"]`)

/** The picture a board was opened from: it stands in while the board itself loads. */
export const openedFrom = (board: string) => (move.board === board ? move.src : undefined)

const plays = () => 'animate' in Element.prototype && !reducedMotion()

/** The layer cut down to a box on it. */
function cut(box: DOMRect) {
  const { innerWidth: width, innerHeight: height } = window
  const side = (value: number) => `${Math.max(0, value)}px`
  return `inset(${side(box.top)} ${side(width - box.right)} ${side(height - box.bottom)} ${side(box.left)} round 8px)`
}

const WHOLE = 'inset(0px 0px 0px 0px round 0px)'

export function openFromPicture(board: string) {
  const picture = pictureOf(board)
  const from = picture?.getBoundingClientRect()
  set({
    phase: from && plays() ? 'opening' : 'still',
    board,
    from,
    src: picture?.querySelector('img')?.src,
  })
  goTo(board)
}

export function foldIntoPicture(board: string) {
  // A second press while it folds must not start over.
  if (move.phase === 'leaving') return
  if (plays()) set({ phase: 'leaving', board })
  else goTo(null)
}

/** Plays the move on the board's layer; Home is under it for as long as `useBoardMove` is not still. */
export function useBoardLayer(layer: RefObject<HTMLElement | null>, board: string | undefined) {
  const { phase, from } = useBoardMove()
  useLayoutEffect(() => {
    const element = layer.current
    if (phase === 'still') return
    // The browser's Back and Forward cut in: a move of one board must never play on another, and
    // one that lost its board is over. An opening may still wait for its address.
    if (board ? move.board !== board : phase === 'leaving') return set({ phase: 'still' })
    if (!element || !board) return
    let gone = false
    let playing: Animation | undefined
    if (phase === 'opening') {
      playing = element.animate({ clipPath: [cut(from!), WHOLE] }, OPEN)
      void playing.finished.then(
        () => set({ ...move, phase: 'still' }),
        () => {},
      )
    } else {
      // Home has just been drawn under the board; two frames let its pictures load from the cache.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (gone) return
          const box = pictureOf(board)?.getBoundingClientRect()
          const seen = box && box.bottom > 0 && box.top < window.innerHeight
          playing = element.animate(
            seen
              ? [
                  { clipPath: WHOLE, opacity: 1 },
                  { opacity: 1, offset: 0.55 },
                  { clipPath: cut(box), opacity: 0 },
                ]
              : { opacity: [1, 0] },
            { ...CLOSE, fill: 'forwards' },
          )
          void playing.finished.then(
            () =>
              flushSync(() => {
                goTo(null)
                set({ phase: 'still' })
              }),
            () => {},
          )
        }),
      )
    }
    return () => {
      gone = true
      playing?.cancel()
    }
  }, [layer, board, phase, from])
}

import { flushSync } from 'react-dom'
import { reducedMotion } from '@/canvas/fly'
import { goTo } from '@/lib/navigation'

const OPEN = { duration: 420, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)' }
const CLOSE = { duration: 300, easing: 'cubic-bezier(0.3, 0.9, 0.25, 1)' }

const pictureOf = (board: string) =>
  document.querySelector(`[data-board-picture="${CSS.escape(board)}"]`)

let opening: { board: string; src?: string } | null = null

/** The picture a board was opened from: it stands in while the board itself loads. */
export const openedFrom = (board: string) => (opening?.board === board ? opening.src : undefined)

/** The window cut down to a box on it. */
function cut(box: DOMRect) {
  const { innerWidth: width, innerHeight: height } = window
  const side = (value: number) => `${Math.max(0, value)}px`
  return `inset(${side(box.top)} ${side(width - box.right)} ${side(height - box.bottom)} ${side(box.left)} round 10px)`
}

const WHOLE = 'inset(0px 0px 0px 0px round 0px)'

const plays = () => 'startViewTransition' in document && !reducedMotion()

/** Opens a board out of its picture on Home; where the browser cannot, it just opens. */
export function openFromPicture(board: string) {
  const frame = pictureOf(board)
  opening = { board, src: frame?.querySelector('img')?.src }
  const picture = frame?.getBoundingClientRect()
  if (!picture || !plays()) return goTo(board)
  const move = document.startViewTransition(() => flushSync(() => goTo(board)))
  void move.ready.then(
    () =>
      document.documentElement.animate(
        { clipPath: [cut(picture), WHOLE] },
        { ...OPEN, pseudoElement: '::view-transition-new(root)', fill: 'both' },
      ),
    () => {},
  )
}

/** Goes Home, the board folding into its picture there. */
export function foldIntoPicture(board: string) {
  if (!plays()) return goTo(null)
  const root = document.documentElement
  // The board leaves from above Home, not from under it.
  root.classList.add('leaving-board')
  const move = document.startViewTransition(() => flushSync(() => goTo(null)))
  void move.ready.then(
    () => {
      const box = pictureOf(board)?.getBoundingClientRect()
      const seen = box && box.bottom > 0 && box.top < window.innerHeight
      root.animate(
        seen ? { clipPath: [WHOLE, cut(box)], opacity: [1, 1, 0] } : { opacity: [1, 0] },
        { ...CLOSE, pseudoElement: '::view-transition-old(root)', fill: 'both' },
      )
    },
    () => {},
  )
  void move.finished.finally(() => root.classList.remove('leaving-board'))
}

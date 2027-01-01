export const BACK_WITHIN_MS = 2000

/** A lost graphics context may come back by itself. Too late, or lost twice, and it is given up. */
export function watchContext(
  canvas: HTMLCanvasElement,
  { back, gone }: { back: () => void; gone: () => void },
) {
  let losses = 0
  let waiting: ReturnType<typeof setTimeout> | undefined
  const lost = (event: Event) => {
    // Without this the browser never gives it back.
    event.preventDefault()
    clearTimeout(waiting)
    // Not from inside the event: giving up destroys what is being told.
    waiting = setTimeout(gone, ++losses > 1 ? 0 : BACK_WITHIN_MS)
  }
  const restored = () => {
    if (losses > 1) return
    clearTimeout(waiting)
    // After PixiJS has taken it up again, which it does on the same event.
    waiting = setTimeout(back)
  }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restored)
  return () => {
    clearTimeout(waiting)
    canvas.removeEventListener('webglcontextlost', lost)
    canvas.removeEventListener('webglcontextrestored', restored)
  }
}

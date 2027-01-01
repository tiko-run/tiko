const KEY = 'tiko.renderer'

export const canPaint = () => 'WebGL2RenderingContext' in window

/** The choice made in Settings. The drawing is read once a page, so the page starts over. */
export function writePainted(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'canvas' : 'html')
  } catch {
    // Private mode or blocked storage: there is nowhere to keep it for the next page.
    return
  }
  const url = new URL(location.href)
  // One in the address would win over the choice again.
  url.searchParams.delete('renderer')
  // Not `replace(url)`: with a # in the address it would only scroll.
  history.replaceState(history.state, '', url)
  location.reload()
}

/** `?renderer=canvas` turns the new drawing on in this browser, `?renderer=html` off. */
function read() {
  try {
    const asked = new URLSearchParams(location.search).get('renderer')
    if (asked === 'canvas' || asked === 'html') localStorage.setItem(KEY, asked)
    return localStorage.getItem(KEY) === 'canvas' && canPaint()
  } catch {
    return false
  }
}

/** Whether elements at rest are drawn by the GPU (specs/072-board-renderer). Read once a page. */
export const PAINTED = read()

let gaveUp = false
/** As `PAINTED`, but false once the board on screen went on in HTML. */
export const isPainting = () => PAINTED && !gaveUp
export const setGaveUp = (now: boolean) => {
  gaveUp = now
}

export const CHROMIUM = /chrom(e|ium)\//i.test(navigator.userAgent)
export const SAFARI = /^((?!chrome|chromium|android).)*safari/i.test(navigator.userAgent)

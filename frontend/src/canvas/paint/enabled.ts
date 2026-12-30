const KEY = 'tiko.renderer'

/** `?renderer=canvas` turns the new drawing on in this browser, `?renderer=html` off. */
function read() {
  try {
    const asked = new URLSearchParams(location.search).get('renderer')
    if (asked === 'canvas' || asked === 'html') localStorage.setItem(KEY, asked)
    return localStorage.getItem(KEY) === 'canvas' && 'WebGL2RenderingContext' in window
  } catch {
    return false
  }
}

/** Whether elements at rest are drawn by the GPU (specs/072-board-renderer). Read once a page. */
export const PAINTED = read()

export const SAFARI = /^((?!chrome|chromium|android).)*safari/i.test(navigator.userAgent)

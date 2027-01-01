import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Vitest runs without globals, so Testing Library cannot register its own cleanup.
afterEach(async () => {
  cleanup()
  // A page is loaded anew between tests: none of them starts in the workspace of the last one.
  // Imported here and not above: a test's mocks must be in place before the module loads.
  const { setWorkspace } = await import('@/lib/workspace')
  setWorkspace(null)
})

// jsdom lacks ResizeObserver, which Radix primitives (radio group, sheet) use.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

// jsdom lacks matchMedia, which the theme uses for "system"; tests run as a light OS.
window.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList

// jsdom lacks these two, which the Radix select calls when it opens.
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.scrollIntoView ??= () => {}

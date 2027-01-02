import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { openServiceWindow, tellOpener } from '@/lib/service-window'

const opened = {
  sessionStorage: { setItem: (key: string, value: string) => sessionStorage.setItem(key, value) },
  location: { replace: vi.fn() },
  close: vi.fn(),
}
beforeEach(() => {
  sessionStorage.clear()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal(
    'open',
    vi.fn(() => opened),
  )
  vi.stubGlobal('close', vi.fn())
  opened.close.mockClear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

test('the small window tells the page it came from, and closes without starting the app', async () => {
  const onBack = vi.fn()
  const start = vi.fn()
  openServiceWindow(onBack)!.go('https://accounts.example.com')
  expect(opened.location.replace).toHaveBeenCalledWith('https://accounts.example.com')
  window.history.replaceState(null, '', '/?flow=f1&other=x')
  tellOpener(start)
  await vi.waitFor(() => expect(window.close).toHaveBeenCalled())
  // Only what the server says is passed on.
  expect(onBack).toHaveBeenCalledExactlyOnceWith({ flow: 'f1' })
  expect(start).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(opened.close).toHaveBeenCalled())
})

test('when nobody hears, it becomes an ordinary page', async () => {
  openServiceWindow(vi.fn())!.close()
  const start = vi.fn()
  tellOpener(start)
  expect(start).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(start).toHaveBeenCalledOnce(), { timeout: 2000 })
  expect(window.close).not.toHaveBeenCalled()
})

test('an ordinary page starts at once', () => {
  const start = vi.fn()
  tellOpener(start)
  expect(start).toHaveBeenCalledOnce()
})

test('a phone and a blocked window go on in the same tab', () => {
  vi.stubGlobal('open', () => null)
  expect(openServiceWindow(vi.fn())).toBeNull()
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  const open = vi.fn()
  vi.stubGlobal('open', open)
  expect(openServiceWindow(vi.fn())).toBeNull()
  expect(open).not.toHaveBeenCalled()
})

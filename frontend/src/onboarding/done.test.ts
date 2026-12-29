import { afterAll, afterEach, expect, test, vi } from 'vitest'
import { onOnboardingDone } from '@/onboarding/done'
import { setTimerPanelOpen } from '@/timers/panel'

const seen: string[] = []
const stop = onOnboardingDone((item) => seen.push(item))
afterAll(stop)

afterEach(() => {
  seen.length = 0
  vi.unstubAllGlobals()
})

test('opening the timer list ticks its item, closing it does not', () => {
  setTimerPanelOpen(true)
  setTimerPanelOpen(false)
  expect(seen).toEqual(['timer_list'])
})

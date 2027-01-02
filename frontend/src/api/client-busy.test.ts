import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { fetchJson } from '@/api/client'

const busy = () =>
  new Response(JSON.stringify({ error: { code: 'tracker_busy', message: 'Try again.' } }), {
    status: 429,
    headers: { 'retry-after': '2' },
  })

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('asks again when the server had no thread left for the tracker', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(busy()).mockResolvedValueOnce(Response.json(1))
  vi.stubGlobal('fetch', fetch)
  const answer = fetchJson('/api/tasks/resolve', z.number(), { method: 'POST' })
  await vi.advanceTimersByTimeAsync(2000)
  expect(await answer).toBe(1)
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('gives up after three more tries', async () => {
  const fetch = vi.fn().mockImplementation(async () => busy())
  vi.stubGlobal('fetch', fetch)
  const answer = expect(fetchJson('/api/tasks/resolve', z.number())).rejects.toMatchObject({
    code: 'tracker_busy',
  })
  await vi.advanceTimersByTimeAsync(10_000)
  await answer
  expect(fetch).toHaveBeenCalledTimes(4)
})

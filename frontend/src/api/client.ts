import { z } from 'zod'
import { apiPath } from '@/lib/workspace'

const apiErrorSchema = z.object({
  error: z.looseObject({ code: z.string(), message: z.string() }),
})

/** Fired when the session is gone, for example after a sign-out everywhere. */
export const AUTH_REQUIRED_EVENT = 'tiko:auth-required'
export const PASSWORD_CHANGE_EVENT = 'tiko:password-change-required'
/** Fired when the person is not in the workspace this tab has open any more. */
export const WORKSPACE_GONE_EVENT = 'tiko:workspace-gone'

export class ApiError extends Error {
  readonly code: string
  /** Seconds from the Retry-After header, when the server sent one. */
  readonly retryAfter?: number
  /** What else the error body carries, such as the trackers of an ambiguous key. */
  readonly details: Record<string, unknown>

  constructor(
    code: string,
    message: string,
    retryAfter?: number,
    details: Record<string, unknown> = {},
  ) {
    super(message)
    this.code = code
    this.retryAfter = retryAfter
    this.details = details
  }
}

export const actionSchema = z.object({ label: z.string(), url: z.string() })

/** The button the server offers next to a refusal, when there is one. */
export function errorAction(error: unknown) {
  return error instanceof ApiError ? actionSchema.safeParse(error.details.action).data : undefined
}

// The server had no thread left for the tracker and did not ask it, so asking again is safe.
const BUSY_TRIES = 3

/** Fetches JSON and validates it; throws ApiError with the backend's unified error body. */
export async function fetchJson<T>(
  path: string,
  schema: z.ZodType<T>,
  init?: RequestInit,
): Promise<T> {
  for (let left = BUSY_TRIES; ; left--) {
    try {
      return await fetchOnce(path, schema, init)
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'tracker_busy' || left === 0) throw error
      await new Promise((resolve) => setTimeout(resolve, (error.retryAfter ?? 2) * 1000))
      if (init?.signal?.aborted) throw error
    }
  }
}

async function fetchOnce<T>(path: string, schema: z.ZodType<T>, init?: RequestInit) {
  const response = await fetch(apiPath(path, init?.method), {
    ...init,
    headers: { 'content-type': 'application/json', ...init?.headers },
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(body)
    const retryAfter = Number(response.headers.get('retry-after')) || undefined
    // One place for every caller, including canvas autosave that bypasses React Query.
    if (parsed.success && parsed.data.error.code === 'auth_required') {
      window.dispatchEvent(new Event(AUTH_REQUIRED_EVENT))
    }
    if (parsed.success && parsed.data.error.code === 'password_change_required') {
      window.dispatchEvent(new Event(PASSWORD_CHANGE_EVENT))
    }
    if (parsed.success && parsed.data.error.code === 'workspace_not_found') {
      window.dispatchEvent(new Event(WORKSPACE_GONE_EVENT))
    }
    throw parsed.success
      ? new ApiError(
          parsed.data.error.code,
          parsed.data.error.message,
          retryAfter,
          parsed.data.error,
        )
      : new ApiError('http_error', `request failed with status ${response.status}`)
  }
  return schema.parse(body)
}

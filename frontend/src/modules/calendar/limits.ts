import { MAX_OFF, MAX_TASKS, type CalendarContent } from '@/modules/calendar/schema'

/** Mirrors MAX_CONTENT_BYTES in backend/app/domain/modules/__init__.py, counted the same way. */
export const MAX_BYTES = 256 * 1024

const bytes = (content: CalendarContent) => new TextEncoder().encode(JSON.stringify(content)).length

/** Why the server would refuse the change; undefined when it fits. Null is one task too many. */
export function refusal(before: CalendarContent, after: CalendarContent | null) {
  if (!after) return `A calendar holds up to ${MAX_TASKS} tasks`
  if (after.off.length > MAX_OFF)
    return `Up to ${MAX_OFF} projects can be off one by one. Switch off the whole tracker instead.`
  const size = bytes(after)
  if (size > MAX_BYTES && size > bytes(before))
    return `This calendar is full: ${MAX_BYTES / 1024} KB. Remove tasks to add more.`
}

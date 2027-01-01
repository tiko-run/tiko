const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
]

const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

/** "3 days ago", "yesterday", "just now"; null when the date is missing or unparsable. */
export function relativeTime(iso: string | null, now = Date.now()): string | null {
  const time = iso ? Date.parse(iso) : NaN
  if (Number.isNaN(time)) return null
  const seconds = (time - now) / 1000
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit)
  }
  return 'just now'
}

const DAY_MS = 24 * 3600 * 1000

/** "30 days left" until the board goes for good; its last 24 hours read "Goes today". */
export function timeLeft(purgeAt: string, now = Date.now()): string {
  // Counted in started days, so a board just deleted shows the 30 days its confirm promised.
  const days = Math.ceil((Date.parse(purgeAt) - now) / DAY_MS)
  return days <= 1 ? 'Goes today' : `${days} days left`
}

/** "31 hours left" until a deleted workspace is erased. */
export function hoursLeft(erasedAt: string, now = Date.now()): string {
  const hours = Math.ceil((Date.parse(erasedAt) - now) / (3600 * 1000))
  if (hours <= 0) return 'No time left'
  return hours === 1 ? 'Under an hour left' : `${hours} hours left`
}

const monthDay = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const monthDayYear = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

/** The day in words: "Nov 16", with the year ("Nov 16, 2026") outside the current one. */
export function shortDate(at: number, now = Date.now()): string {
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
  return (sameYear ? monthDay : monthDayYear).format(at)
}

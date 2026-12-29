import { formatDay, parseDay, type Day } from '@/modules/gantt/timeline'

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]
const MS_PER_DAY = 86_400_000

/** From "jan", "sept" or the full name; 0 for a word that is no month. */
const monthOf = (name: string) => MONTHS.findIndex((month) => month.startsWith(name)) + 1

function dayOf(year: number, month: number, date: number): Day | undefined {
  const day = Date.UTC(year, month - 1, date) / MS_PER_DAY
  // Feb 30 would roll over into March.
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(date).padStart(2, '0')}`
  return Number.isFinite(day) && formatDay(day) === iso ? day : undefined
}

/** Without a year, the date nearest to today: "Jan 5" typed in December is next month. */
function nearest(month: number, date: number, now: Day) {
  const year = Number(formatDay(now).slice(0, 4))
  return [year - 1, year, year + 1]
    .map((y) => dayOf(y, month, date))
    .filter((day) => day !== undefined)
    .sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0]
}

/**
 * A date as people type it: "2027-01-05", "5.1.2027", "Jan 5", "5 January 2027", "tomorrow".
 * No slashes: "1/5" is two different days on two sides of the ocean.
 */
export function readDate(text: string, now: Day): string | undefined {
  const typed = text.trim().toLowerCase()
  const word = { today: 0, tomorrow: 1, yesterday: -1 }[typed]
  if (word !== undefined) return formatDay(now + word)
  const at = (month: number, date: string, year?: string) =>
    year ? dayOf(Number(year), month, Number(date)) : nearest(month, Number(date), now)

  let day: Day | undefined
  let match: RegExpMatchArray | null
  if ((match = typed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)))
    day = at(Number(match[2]), match[3], match[1])
  else if ((match = typed.match(/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4})?)?$/)))
    day = at(Number(match[2]), match[1], match[3])
  else if ((match = typed.match(/^([a-z]{3,})\.? (\d{1,2})(?:,? (\d{4}))?$/)))
    day = at(monthOf(match[1]), match[2], match[3])
  else if ((match = typed.match(/^(\d{1,2}) ([a-z]{3,})\.?(?:,? (\d{4}))?$/)))
    day = at(monthOf(match[2]), match[1], match[3])
  return day === undefined ? undefined : formatDay(day)
}

/** "Jan 5, 2027": how a date field shows its day. */
export function showDate(iso: string) {
  return new Date(parseDay(iso) * MS_PER_DAY).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

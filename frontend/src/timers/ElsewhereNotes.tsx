import { TimerNotes } from './TimerNotes'
import { useElsewhereNotes } from './useElsewhereNotes'

/** Notes of a page that has no reminders of its own: Home, or a board behind a public link. */
export function ElsewhereNotes() {
  return <TimerNotes notes={useElsewhereNotes(null)} />
}

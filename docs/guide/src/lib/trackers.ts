// What tiko does with each tracker, from the file `make trackers` writes.
import data from '../data/trackers.json'

type Answer = { answer: string; text?: string; issue?: number; by?: string }

// The demo tasks are not a tracker anyone chooses.
const shown = data.trackers.filter((tracker) => tracker.id !== 'demo')
const support = (tracker: (typeof shown)[number], id: string) => (tracker.support as Record<string, Answer>)[id]

const issueUrl = (issue: number) => `https://github.com/tiko-run/tiko/issues/${issue}`
const word = ({ answer, by }: Answer) =>
  answer === 'not_yet' ? 'Not yet' : answer === 'no' ? 'No' : by === 'query' ? 'By query' : by === 'titles' ? 'By title' : 'Yes'

export const trackers = shown.map((tracker) => tracker.name)

export const rows = data.capabilities.map(({ id, label }) => ({
  label,
  cells: shown.map((tracker) => {
    const given = support(tracker, id)
    return { answer: given.answer, word: word(given), href: given.issue ? issueUrl(given.issue) : undefined }
  }),
}))

/** Limits and reasons, by tracker. */
export const notes = shown.map((tracker) => ({
  name: tracker.name,
  items: data.capabilities.flatMap(({ id, label }) => {
    const { text } = support(tracker, id)
    return text ? [{ label, text }] : []
  }),
}))

/** The same for the page's Markdown twin. */
export const markdown = [
  `| | ${trackers.join(' | ')} |`,
  `|---|${trackers.map(() => '---|').join('')}`,
  ...rows.map(({ label, cells }) => `| ${label} | ${cells.map((c) => (c.href ? `[${c.word}](${c.href})` : c.word)).join(' | ')} |`),
  '',
  ...notes.flatMap(({ name, items }) => [`**${name}**`, '', ...items.map((i) => `- ${i.label}: ${i.text}`), '']),
].join('\n')

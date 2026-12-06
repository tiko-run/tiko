/** People from a CSV file or a table pasted from a spreadsheet (spec 060): `name` and `teams`,
 * or without a heading a name and then teams. */
export type TableRow = { name: string; teams: string[] }
export type Table = { rows: TableRow[]; error?: string }

const DELIMITERS = ['\t', ';', ','] as const

/** Splits CSV text into records, with quoted fields that may hold delimiters and line breaks;
 * null when a quote is never closed. */
function records(text: string, delimiter: string): string[][] | null {
  const out: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      } else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === '') quoted = true
    else if (c === delimiter) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      out.push(row)
      row = []
      field = ''
    } else field += c
  }
  if (quoted) return null
  if (field !== '' || row.length) out.push([...row, field])
  return out.filter((r) => r.some((cell) => cell.trim() !== ''))
}

/** The first row with a delimiter, quoted parts left out so a delimiter inside a heading counts
 * not; a list that starts with a bare name still splits by what the next rows use. */
function header(text: string): string {
  let out = ''
  let quoted = false
  const split = (line: string) => DELIMITERS.some((d) => line.includes(d))
  for (const c of text) {
    if (c === '"') quoted = !quoted
    else if (!quoted && (c === '\n' || c === '\r')) {
      if (split(out)) break
      out = ''
    } else if (!quoted) out += c
  }
  return out
}

export function parsePeople(text: string): Table {
  const clean = text.replace(/^﻿/, '')
  const first = header(clean)
  // A heading-less `Ann Lee,Payments;Core` holds both, so the first one met splits the columns.
  const delimiter = first.includes('\t')
    ? '\t'
    : (DELIMITERS.filter((d) => first.includes(d)).sort(
        (a, b) => first.indexOf(a) - first.indexOf(b),
      )[0] ?? ',')
  const found = records(clean, delimiter)
  if (!found) return { rows: [], error: 'A quote is never closed.' }
  const [head] = found
  if (!head) return { rows: [], error: 'The table is empty.' }
  const columns = head.map((cell) => cell.trim().toLowerCase())
  const headed = columns.includes('name') || columns.includes('teams')
  const name = headed ? columns.indexOf('name') : 0
  if (name < 0) return { rows: [], error: 'The first row needs a column named "name".' }
  const teams = columns.indexOf('teams')
  // Teams are split by `;`, or by `,` when `;` already splits the columns.
  const between = delimiter === ';' ? ',' : ';'
  const teamCells = (cells: string[]) =>
    headed ? (teams < 0 ? [] : [cells[teams] ?? '']) : cells.slice(1)
  const rows = (headed ? found.slice(1) : found)
    .map((cells) => ({
      name: (cells[name] ?? '').trim(),
      teams: [
        ...new Set(
          teamCells(cells)
            .flatMap((cell) => cell.split(between))
            .map((t) => t.trim())
            .filter(Boolean),
        ),
      ],
    }))
    .filter((row) => row.name)
  return { rows }
}

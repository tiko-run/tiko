/** People from a CSV file or a table pasted from a spreadsheet (spec 060): `name` and `teams`. */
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

/** The first nonblank row with its quoted parts left out, so a delimiter inside a heading
 * counts not. */
function header(text: string): string {
  let out = ''
  let quoted = false
  for (const c of text) {
    if (c === '"') quoted = !quoted
    else if (!quoted && (c === '\n' || c === '\r')) {
      if (out.trim()) break
      out = ''
    } else if (!quoted) out += c
  }
  return out
}

export function parsePeople(text: string): Table {
  const clean = text.replace(/^﻿/, '')
  const first = header(clean)
  const delimiter = DELIMITERS.find((d) => first.includes(d)) ?? ','
  const found = records(clean, delimiter)
  if (!found) return { rows: [], error: 'A quote is never closed.' }
  const [head, ...body] = found
  if (!head) return { rows: [], error: 'The table is empty.' }
  const columns = head.map((cell) => cell.trim().toLowerCase())
  const name = columns.indexOf('name')
  const teams = columns.indexOf('teams')
  if (name < 0) return { rows: [], error: 'The first row needs a column named "name".' }
  // Teams are split by `;`, or by `,` when `;` already splits the columns.
  const between = delimiter === ';' ? ',' : ';'
  const rows = body
    .map((cells) => ({
      name: (cells[name] ?? '').trim(),
      teams:
        teams < 0
          ? []
          : [
              ...new Set(
                (cells[teams] ?? '')
                  .split(between)
                  .map((t) => t.trim())
                  .filter(Boolean),
              ),
            ],
    }))
    .filter((row) => row.name)
  return { rows }
}

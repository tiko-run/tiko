/** People from a CSV file or a table pasted from a spreadsheet (spec 060): `name` and `teams`. */
export type TableRow = { name: string; teams: string[] }
export type Table = { rows: TableRow[]; error?: string }

const DELIMITERS = ['\t', ';', ','] as const

/** Splits CSV text into records, with quoted fields that may hold delimiters and line breaks. */
function records(text: string, delimiter: string): string[][] {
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
  if (field !== '' || row.length) out.push([...row, field])
  return out.filter((r) => r.some((cell) => cell.trim() !== ''))
}

export function parsePeople(text: string): Table {
  const header = text.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = DELIMITERS.find((d) => header.includes(d)) ?? ','
  const [head, ...body] = records(text.replace(/^﻿/, ''), delimiter)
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

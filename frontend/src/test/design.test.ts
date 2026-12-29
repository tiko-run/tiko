import { expect, test } from 'vitest'
import css from '@/index.css?raw'
import { cn, TEXT_ROLES } from '@/lib/utils'

const files = Object.entries(
  import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true }),
).filter(([file]) => !file.endsWith('.test.tsx'))

// What a component may not decide by itself, and what to write instead. shadcn's own files are
// checked too: a component added by its CLI comes with its own shadows and animations.
const RULES: [RegExp, string][] = [
  [/\btext-\[[\d.]+px\]/, 'a text role: text-caption, text-ui, text-body'],
  [/\brounded-\[[34]px\]/, 'rounded-tag or rounded-control'],
  [
    /\bshadow-(2xs|xs|sm|md|lg|xl|2xl|\[)/,
    'surface-* or shadow-raised, -chrome, -overlay, -lifted',
  ],
  [
    /\b(animate-(in|out)|fade-in|zoom-in|slide-in)\b/,
    'motion-overlay, motion-fade or motion-sheet',
  ],
  [/\bduration-(\d+|\[)/, 'duration-(--motion-fast) and its neighbors'],
  [/\b(bg|text|border)-[a-z]+-\d{2,3}\b|#[0-9a-f]{6}\b/i, 'a color of the theme'],
  [
    /\btype="(date|time|datetime-local|month|week|number|range|color|checkbox|radio)"|<(select|datalist|progress|meter)\b/,
    "a control of ours, not the browser's: DateInput, DayGrid, NumberField, Select, Slider, Checkbox",
  ],
  [/from ['"]cn['"]/, "cn from '@/lib/utils', which knows the text roles"],
]

test.each(RULES)('components do not use %s', (pattern, instead) => {
  const found = files.flatMap(([file, text]) =>
    text
      .split('\n')
      .flatMap((line, i) =>
        pattern.test(line) ? [`${file}:${i + 1} ${line.match(pattern)![0]}`] : [],
      ),
  )
  expect(found, `use ${instead}`).toEqual([])
})

test('every text role of the theme is known to cn, and keeps a color beside it', () => {
  const theme = css.slice(css.indexOf('@theme {'), css.indexOf('@theme inline'))
  const roles = [...theme.matchAll(/--text-([a-z]+):/g)].map((match) => match[1])
  expect(roles).toEqual(TEXT_ROLES)
  expect(cn('text-ui text-muted-foreground')).toBe('text-ui text-muted-foreground')
  expect(cn('text-ui', 'text-caption')).toBe('text-caption')
})

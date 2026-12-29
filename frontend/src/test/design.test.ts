import { expect, test } from 'vitest'
import css from '@/index.css?raw'
import design from '../../../DESIGN.md?raw'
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
  [
    /MenuPrimitive\.Sub|MenuSub\b/,
    'MenuPages: a second page of the same menu, not a menu beside it',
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

// These draw a thing of their own: a day, a bar, a color, a vote, a place in the navigation. A
// button that is only a button, a row, a cross or a link is `Button`.
const OWN_BUTTONS = [
  'calendar/Months',
  'calendar/TaskChip',
  'calendar/Week',
  'canvas/SelectionBar',
  'canvas/StickerPicker',
  'canvas/nodes/Reactions',
  'components/DayGrid',
  'components/ui/number-field',
  'focus/FocusCapsule',
  'home/Side',
  'modules/gantt/GanttColumns',
  'modules/gantt/GanttLabel',
  'modules/gantt/GanttModule',
  'modules/gantt/GanttSort',
  'modules/gantt/GanttStages',
  'modules/gantt/Links',
  'modules/gantt/Milestone',
  'modules/gantt/TimeOffLane',
  'settings/SettingsDialog',
  'settings/sections/Planning',
  'settings/sections/Section',
  'voting/VoteControl',
]

test('a plain button is Button, not one styled by hand', () => {
  const raw = files.filter(([, text]) => /<button\b/.test(text))
  expect(raw.map(([file]) => file.replace(/^\.\.\//, '').replace('.tsx', '')).sort()).toEqual(
    [...OWN_BUTTONS].sort(),
  )
})

// DESIGN.md is what people and agents read before they draw. A color changed in one place only
// would send the next one after the old look.
test('the colors in DESIGN.md are the ones in index.css', () => {
  const color = design.slice(design.indexOf('## Color'), design.indexOf('## Typography'))
  const [light, dark] = color.split('Dark theme')
  const block = (from: string) => {
    const start = css.indexOf(from)
    return css.slice(start, css.indexOf('\n}', start))
  }
  const said = (text: string) =>
    [...text.matchAll(/`--([a-z-]+)`[^`\n]*`(oklch\([^`]+\))`/g)].map(
      ([, token, value]) => `--${token}: ${value}`,
    )
  const wrong = (text: string, theme: string) =>
    said(text).filter((line) => !theme.includes(`${line};`))
  expect(said(light).length).toBeGreaterThan(8)
  expect(said(dark).length).toBeGreaterThan(8)
  expect(wrong(light, block(':root {'))).toEqual([])
  expect(wrong(dark, block('.dark {'))).toEqual([])
})

// Bare or through window, in components and in helpers.
const DIALOG = /(?<![\w.$])(?:(?:window|globalThis|self)\.)?(?:alert|confirm|prompt)\(/

test('nothing opens a dialog of the browser', () => {
  for (const call of ['alert(x)', 'if (confirm("Sure?"))', 'window.prompt("Name")'])
    expect(call).toMatch(DIALOG)
  for (const call of ['menu.confirm(x)', 'onConfirm()', 'toConfirm(x)'])
    expect(call).not.toMatch(DIALOG)
  const helpers = Object.entries(
    import.meta.glob<string>('../**/*.ts', { query: '?raw', import: 'default', eager: true }),
  ).filter(([file]) => !file.includes('.test.'))
  const found = [...files, ...helpers].filter(([, text]) => DIALOG.test(text))
  expect(
    found.map(([file]) => file),
    'use Confirm, or toastUndo for what can be put back',
  ).toEqual([])
})

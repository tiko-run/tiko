export const STICKY_FONT = 14
export const STICKY_MAX_CHARS = 2000

const FLOOR = 1
const STEP = 0.25

/** Largest font size up to `max` for which `fits` holds; no practical lower bound. */
export function fitFontSize(fits: (size: number) => boolean, max = STICKY_FONT): number {
  // Most notes fit at full size, so one measurement settles them.
  if (fits(max)) return max
  let low = FLOOR
  let high = max
  while (high - low > STEP) {
    const mid = (low + high) / 2
    if (fits(mid)) low = mid
    else high = mid
  }
  return Math.floor(low / STEP) * STEP
}

const fitted = new WeakMap<object, number>()

/** Keeps the size a note's text was fitted to, for its light version (nodes/far.tsx). */
export const rememberFit = (data: object, size: number) => void fitted.set(data, size)

/** The size a note's text was fitted to, or a guess by its length before the note was measured. */
export function fitOf(data: { text: string; font?: number }, width: number, height: number) {
  const known = fitted.get(data)
  if (known) return known
  // Half an em a letter and the note's own line height and padding; a line break ends a line early.
  const fits = (size: number) => {
    const letters = Math.max(1, Math.floor((width - 24) / (size * 0.5)))
    const lines = data.text
      .split('\n')
      .reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / letters)), 0)
    return lines * size * 1.35 <= height - 24
  }
  return fitFontSize(fits, data.font ?? STICKY_FONT)
}

/** Whether an edit would push a field past `limit`, counting the selection it replaces. */
export function wouldExceed(
  field: { value: string; selectionStart: number | null; selectionEnd: number | null },
  added: number,
  limit = STICKY_MAX_CHARS,
): boolean {
  const replaced = (field.selectionEnd ?? 0) - (field.selectionStart ?? 0)
  return added > 0 && field.value.length - replaced + added > limit
}

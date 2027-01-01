const TYPES: Record<string, string> = {
  task_card: 'Card',
  sticky: 'Sticky note',
  shape: 'Shape',
  text: 'Text',
  frame: 'Frame',
  code: 'Code',
  image: 'Picture',
}
const LONGEST = 80

/** What an element is called while it is a picture: its type and the start of its text. */
export function spoken(type: string, element: HTMLElement) {
  // innerText keeps words of different blocks apart; jsdom has none.
  const text = element.innerText ?? element.textContent ?? ''
  const words = text.replace(/\s+/g, ' ').trim()
  const kind = TYPES[type] ?? 'Element'
  if (!words) return kind
  return `${kind}: ${words.length > LONGEST ? `${words.slice(0, LONGEST).trimEnd()}…` : words}`
}

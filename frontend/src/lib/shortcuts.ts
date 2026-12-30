import { useLayoutEffect, useRef } from 'react'
import { useHotkeys, type HotkeyCallback, type Options } from 'react-hotkeys-hook'

type Shortcut = {
  /** react-hotkeys-hook syntax; a comma separates alternatives, `mod` is Cmd on macOS and Ctrl elsewhere. */
  keys: string
  label: string
  group: 'General' | 'Tools' | 'Edit' | 'Canvas'
  /** Shown instead of the keys when they read badly, like shift+slash for "?". */
  display?: string
}

/** Every keyboard shortcut in one place: the help dialog lists them and tooltips show them. */
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)

export const SHORTCUTS = {
  help: { keys: 'shift+slash', display: '?', label: 'Keyboard shortcuts', group: 'General' },
  search: { keys: 'mod+k, mod+f', label: 'Search the board', group: 'General' },
  commands: { keys: 'mod+p, mod+shift+p', label: 'Commands', group: 'General' },
  settings: { keys: 'mod+comma', label: 'Settings', group: 'General' },
  day: { keys: 'd', label: 'My day', group: 'General' },
  // On Home, where no board takes the search keys.
  findBoard: {
    keys: 'slash, mod+k',
    display: '/',
    label: 'Find a board on Home',
    group: 'General',
  },
  // Handled by the search palette; listed so the help dialog and the palette show it.
  selectMatches: { keys: 'mod+enter', label: 'Select all search results', group: 'General' },
  select: { keys: 'v', label: 'Select', group: 'Tools' },
  hand: { keys: 'h', label: 'Hand', group: 'Tools' },
  frame: { keys: 'f', label: 'Frame', group: 'Tools' },
  sticky: { keys: 'n', label: 'Sticky note', group: 'Tools' },
  text: { keys: 't', label: 'Text', group: 'Tools' },
  code: { keys: 'k', label: 'Code', group: 'Tools' },
  shape: { keys: 's', label: 'Shapes', group: 'Tools' },
  timer: { keys: 'r', label: 'Reminder', group: 'Tools' },
  image: { keys: 'i', label: 'Image', group: 'Tools' },
  sticker: { keys: 'e', label: 'Stickers', group: 'Tools' },
  card: { keys: 'c', label: 'Task card', group: 'Tools' },
  module: { keys: 'm', label: 'More tools', group: 'Tools' },
  cancel: { keys: 'escape', label: 'Back to Select', group: 'Tools' },
  undo: { keys: 'mod+z', label: 'Undo', group: 'Edit' },
  redo: { keys: 'mod+shift+z, ctrl+y', label: 'Redo', group: 'Edit' },
  copy: { keys: 'mod+c', label: 'Copy', group: 'Edit' },
  cut: { keys: 'mod+x', label: 'Cut', group: 'Edit' },
  paste: { keys: 'mod+v', label: 'Paste at the cursor', group: 'Edit' },
  pasteCode: { keys: 'mod+shift+v', label: 'Paste as code', group: 'Edit' },
  duplicate: { keys: 'mod+d', label: 'Duplicate', group: 'Edit' },
  group: { keys: 'mod+g', label: 'Group', group: 'Edit' },
  ungroup: { keys: 'mod+shift+g', label: 'Ungroup', group: 'Edit' },
  lock: { keys: 'mod+shift+l', label: 'Lock or unlock', group: 'Edit' },
  toFront: { keys: 'bracketright', display: ']', label: 'Bring to front', group: 'Edit' },
  toBack: { keys: 'bracketleft', display: '[', label: 'Send to back', group: 'Edit' },
  selectAll: { keys: 'mod+a', label: 'Select all', group: 'Edit' },
  labelArrow: { keys: 'enter', label: 'Label the selected arrow', group: 'Edit' },
  // Handled by the text editor; listed so the help dialog is complete.
  textBold: { keys: 'mod+b', label: 'Bold words while editing a text', group: 'Edit' },
  textItalic: { keys: 'mod+i', label: 'Italic words', group: 'Edit' },
  textStrike: { keys: 'mod+shift+x', label: 'Strike words through', group: 'Edit' },
  textLink: { keys: 'mod+k', label: 'Link on words', group: 'Edit' },
  // Handled by the canvas library; listed so the help dialog is complete.
  remove: { keys: 'delete, backspace', label: 'Delete selection', group: 'Edit' },
  addToSelection: {
    keys: 'shift',
    display: 'Shift + click',
    label: 'Add to selection',
    group: 'Edit',
  },
  back: { keys: 'b', label: 'Back to where you were', group: 'Canvas' },
  pan: { keys: 'space', display: 'Space + drag', label: 'Pan', group: 'Canvas' },
  copyDrag: {
    keys: 'alt',
    display: 'Alt + drag',
    label: 'Drag a copy',
    group: 'Edit',
  },
  freeDrag: {
    keys: 'mod',
    display: isMac ? '⌘ + drag' : 'Ctrl + drag',
    label: 'Move without snapping',
    group: 'Canvas',
  },
} satisfies Record<string, Shortcut>

export type ShortcutId = keyof typeof SHORTCUTS

const KEY_NAMES: Record<string, string> = {
  mod: isMac ? '⌘' : 'Ctrl',
  ctrl: isMac ? '⌃' : 'Ctrl',
  shift: 'Shift',
  alt: isMac ? '⌥' : 'Alt',
  escape: 'Esc',
  comma: ',',
  enter: '↵',
  delete: 'Delete',
  backspace: 'Backspace',
  space: 'Space',
}

/** Human-readable alternatives, each a list of keys: "mod+d" → [["⌘", "D"]]. */
export function formatShortcut(id: ShortcutId): string[][] {
  const shortcut: Shortcut = SHORTCUTS[id]
  if (shortcut.display) return [[shortcut.display]]
  return shortcut.keys.split(',').map((combo) =>
    combo
      .trim()
      .split('+')
      .map((key) => KEY_NAMES[key] ?? key.toUpperCase()),
  )
}

/** Keys at the right of a menu item, as menus write them: "⌘⇧L" on a Mac, "Ctrl+Shift+L" elsewhere. */
export function menuKeys(id: ShortcutId) {
  const [keys] = formatShortcut(id)
  return isMac ? keys.map((key) => (key === 'Shift' ? '⇧' : key)).join('') : keys.join('+')
}

/** Tooltip text like "Frame (F)". */
export function withShortcut(id: ShortcutId) {
  return `${SHORTCUTS[id].label} (${formatShortcut(id)[0].join('+')})`
}

/** What must be closed first before `D` opens My day, or closes it: a dialog, or a list over it. */
export const overMyDay = () =>
  document.querySelector(
    document.querySelector('[data-my-day]')
      ? '[data-slot="dialog-content"], [data-slot="popover-content"], [data-slot="dropdown-menu-content"]'
      : '[data-slot="dialog-content"], [data-slot="sheet-content"]',
  ) !== null

// Board shortcuts must not act on the canvas hidden behind Settings or another dialog.
const dialogOpen = () =>
  document.querySelector('[data-slot="dialog-content"], [data-slot="sheet-content"]') !== null

/** For undo and redo: an expanded module edits the board, so its view lets them through. */
export const dialogOverBoard = () =>
  document.querySelector(
    '[data-slot="dialog-content"]:not([data-module-expanded]), [data-slot="sheet-content"]',
  ) !== null

/** Binds a shortcut from the registry; ignored while typing in inputs or with a dialog open. */
export function useShortcut(id: ShortcutId, handler: HotkeyCallback, options?: Options) {
  // The library memoizes the callback; a ref keeps the latest one without dependency lists.
  const latest = useRef(handler)
  useLayoutEffect(() => {
    latest.current = handler
  })
  return useHotkeys(SHORTCUTS[id].keys, (...args) => latest.current(...args), {
    preventDefault: true,
    ignoreEventWhen: dialogOpen,
    ...options,
  })
}

import { cn } from '@/lib/utils'

// Long titles are cut so the status lozenge after them always stays visible.
const SUMMARY_LIMIT = 120

export const clip = (text: string) =>
  text.length > SUMMARY_LIMIT ? `${text.slice(0, SUMMARY_LIMIT).trimEnd()}…` : text

/** The card's box, the same for the full card and its light version: its size comes from here. */
export const cardLook = (collapsed: boolean) =>
  cn(
    'bg-card text-card-foreground w-max max-w-80 rounded-md border px-2 text-ui leading-5 wrap-anywhere',
    collapsed ? 'py-px' : 'py-1',
  )

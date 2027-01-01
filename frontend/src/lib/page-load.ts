/** Loads a page anew, this one without an address. Nothing in memory goes along. */
export function loadPage(href?: string) {
  if (href) window.location.assign(href)
  else window.location.reload()
}

/** The same with nothing to come Back to, as after a link that works once. */
export const replacePage = (href: string) => window.location.replace(href)

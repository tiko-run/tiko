import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'

type ItemProps = {
  onSelect?: (event: Event) => void
  className?: string
  children?: ReactNode
}
/** The items of the menu the pages are in: a dropdown's or a context menu's. */
export type MenuKit = { Item: ComponentType<ItemProps>; Separator: ComponentType }

const pageOf = (item: Element) => item.querySelector<HTMLElement>('[data-page]')?.dataset.page

type Props = {
  kit: MenuKit
  /** What each page holds, by its name; `more` on the first page opens one, under another label
   * when it says what is chosen there. */
  pages: Record<string, ReactNode>
  children: (more: (page: string, icon?: ReactNode, label?: string) => ReactNode) => ReactNode
}

/**
 * A menu whose longer choices are a second page in the same place, with a way back, and not a
 * second menu beside it. It lives inside the menu's content, so every opening starts at the top.
 */
export function MenuPages({ kit: { Item, Separator }, pages, children }: Props) {
  const [page, setPage] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // The page just left: the focus goes back to the item that opened it.
  const left = useRef<string | null>(null)
  const go = (next: string | null) => {
    left.current = page
    setPage(next)
  }
  useLayoutEffect(() => {
    if (page === null && left.current === null) return
    const items = [...(box.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])]
    const target =
      page === null
        ? items.find((item) => pageOf(item) === left.current)
        : (items.slice(1).find((item) => !item.hasAttribute('data-disabled')) ?? items[0])
    target?.focus()
  }, [page])

  const turn = (next: string | null) => (event: Event) => {
    event.preventDefault()
    go(next)
  }
  const more = (name: string, icon?: ReactNode, label = name) => (
    <Item onSelect={turn(name)}>
      {icon}
      <span data-page={name} className="min-w-0 truncate">
        {label}
      </span>
      <ChevronRight strokeWidth={1.75} className="ml-auto" />
    </Item>
  )
  const shown = page !== null && page in pages ? page : null
  return (
    <div
      ref={box}
      key={shown ?? ''}
      className={
        shown !== null ? 'menu-page' : left.current !== null ? 'menu-page-back' : undefined
      }
      onKeyDown={(event) => {
        const item = (event.target as HTMLElement).closest('[role^="menuitem"]')
        const opens = item && pageOf(item)
        if (event.key === 'ArrowRight' && shown === null && opens) go(opens)
        else if (event.key === 'ArrowLeft' && shown !== null) go(null)
        else return
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      {shown === null ? (
        children(more)
      ) : (
        <>
          <Item onSelect={turn(null)} className="font-medium">
            <ChevronLeft strokeWidth={1.75} />
            {shown}
          </Item>
          <Separator />
          {pages[shown]}
        </>
      )}
    </div>
  )
}

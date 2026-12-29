import { openedFrom } from '@/lib/board-transition'

/** A board that is still loading: its picture from Home, about where its elements will be. */
export function Opening({ board }: { board: string }) {
  const src = openedFrom(board)
  return (
    <div className="bg-background absolute inset-0 p-[6%]">
      {src && <img src={src} alt="" className="size-full object-contain opacity-60" />}
    </div>
  )
}

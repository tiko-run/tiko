import { useEffect } from 'react'

// The board's name and the count of reminders that went off come from different places.
let board: string | undefined
let count = 0

function show() {
  document.title = `${count > 0 ? `(${count}) ` : ''}${board ? `${board} – tiko` : 'tiko'}`
}

/** Names the open board in the browser tab, so several open boards are told apart. */
export function useBoardTitle(name: string | undefined) {
  useEffect(() => {
    board = name
    show()
    return () => {
      board = undefined
      show()
    }
  }, [name])
}

/** Counts reminders that went off in the browser tab. */
export function useTitleCount(n: number) {
  useEffect(() => {
    count = n
    show()
    return () => {
      count = 0
      show()
    }
  }, [n])
}

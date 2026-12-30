import { useEffect, useRef } from 'react'
import { setElement } from '@/lib/navigation'
import { setMyDay } from './open'

type Find = (ref: string) => string | undefined

let find: Find | null = null

/** The open board says which card has a task, so My day can move to it. */
export function useCardsForMyDay(next: Find) {
  const latest = useRef(next)
  useEffect(() => {
    latest.current = next
  })
  useEffect(() => {
    const own: Find = (ref) => latest.current(ref)
    find = own
    return () => {
      if (find === own) find = null
    }
  }, [])
}

/** Closes My day and moves to the task's card; undefined when no open board has one. */
export function showOnBoard(ref: string): (() => void) | undefined {
  const card = find?.(ref)
  if (!card) return undefined
  return () => {
    setMyDay(false)
    setElement(card)
  }
}

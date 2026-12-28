import { useEffect, useState } from 'react'
import { today } from '@/modules/gantt/timeline'

/** Today where the person is; a calendar left open overnight moves on. */
export function useToday() {
  const [now, setNow] = useState(() => today())
  useEffect(() => {
    const timer = setInterval(() => setNow(today()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return now
}

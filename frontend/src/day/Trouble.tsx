import { AlertTriangle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { relativeTime } from '@/lib/time'
import { openSettings } from '@/settings/store'
import { SourceMark } from '@/sources/SourceMark'
import { setMyDay } from './open'
import type { Late } from './tasks'

function tryIn(seconds: number) {
  if (seconds < 90) return `Next try in ${seconds} seconds.`
  return `Next try in ${Math.round(seconds / 60)} minutes.`
}

/** One place for every tracker whose tasks are old, however many there are. */
export function Trouble({ late }: { late: Late[] }) {
  if (late.length === 0) return null
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          className="data-[state=open]:bg-accent h-9 gap-1.5 px-2.5 text-ui font-normal max-md:px-2"
        >
          <AlertTriangle className="text-warning size-4" strokeWidth={1.75} />
          {late.length === 1
            ? `${late[0].name} is out of date`
            : `${late.length} trackers are out of date`}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(24rem,calc(100vw-2rem))] p-1.5">
        <ul>
          {late.map(({ id, name, why, syncedAt, wait, refused }) => (
            <li key={id} className="flex items-start gap-1 px-2 py-1.5">
              <span className="flex h-5 w-6 shrink-0 items-center">
                {id && <SourceMark source={id} />}
              </span>
              <div className="text-muted-foreground min-w-0 flex-1 text-caption">
                <p className="text-foreground text-body font-medium">{name}</p>
                <p>
                  {why} {!refused && wait ? tryIn(wait) : ''}
                </p>
                <p>
                  {syncedAt
                    ? `Its tasks are from ${relativeTime(syncedAt)}.`
                    : 'Its tasks were not read yet.'}
                </p>
              </div>
              {refused && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setMyDay(false)
                    openSettings('tracker')
                  }}
                >
                  Connect again
                </Button>
              )}
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

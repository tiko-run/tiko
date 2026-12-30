import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { DaySettings } from '@/api/day'
import { Button } from '@/components/ui/button'
import { restoreFocusForKeyboard } from '@/lib/input-modality'
import { BoardSourcesContext } from '@/sources/board-sources'
import { Cell } from './Cell'
import { MyTasksContext, useAskMyTasks } from './tasks'
import { Trouble } from './Trouble'
import { LAYOUT } from './widgets'

type Props = {
  person: string
  open: boolean
  onClose: () => void
  kept: DaySettings['widgets']
  onSettings: (widget: string, next: Record<string, unknown>) => void
}

/** The sheet of My day. It moves by a transition, so a second press turns it back halfway. */
export function DaySheet({ open, onClose, ...day }: Props) {
  const [mounted, setMounted] = useState(open)
  const [shown, setShown] = useState(false)
  // The portal draws a step after the dialog, so its node is state and not a ref.
  const [sheet, setSheet] = useState<HTMLDivElement | null>(null)
  if (open && !mounted) setMounted(true)

  useLayoutEffect(() => {
    // The closed look must be drawn once, or there is nothing to move from.
    if (sheet) void sheet.offsetHeight
    setShown(open && sheet !== null)
  }, [open, sheet])

  useEffect(() => {
    if (open || shown || !sheet) return
    let left = false
    const moving = sheet.getAnimations?.() ?? []
    void Promise.allSettled(moving.map((move) => move.finished)).then(() => {
      if (!left) setMounted(false)
    })
    return () => {
      left = true
    }
  }, [open, shown, sheet])

  return (
    <Dialog.Root open={mounted} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay data-shown={shown} className="day-shade fixed inset-0 z-50" />
        <Dialog.Content
          ref={setSheet}
          aria-describedby={undefined}
          // Keys of the board stay quiet under it, as under any sheet.
          data-slot="sheet-content"
          data-my-day=""
          data-shown={shown}
          onOpenAutoFocus={(event) => {
            // The first thing in it would be a number.
            event.preventDefault()
            sheet?.focus()
          }}
          onCloseAutoFocus={restoreFocusForKeyboard}
          onInteractOutside={(event) => {
            // An Undo is pressed in a toast, over the sheet.
            const { target } = event.detail.originalEvent
            if (target instanceof Element && target.closest('[data-sonner-toaster]'))
              event.preventDefault()
          }}
          className="day-sheet surface-overlay bg-background! rounded-t-dialog! fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[88dvh] max-w-[1840px] flex-col rounded-b-none! border-b-0! text-body outline-none md:h-[74dvh]"
        >
          <Inside {...day} />
          <Dialog.Close asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Close"
              className="absolute top-3.5 right-4"
            >
              <X />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const ASKING_MS = 600

function Inside({ person, kept, onSettings }: Omit<Props, 'open' | 'onClose'>) {
  const mine = useAskMyTasks(person)
  const sources = useMemo(() => ({ mixed: mine.mixed, defaultSource: '' }), [mine.mixed])
  // A quick wait is not mentioned.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), ASKING_MS)
    return () => clearTimeout(timer)
  }, [])
  const cell = (widget: (typeof LAYOUT)[keyof typeof LAYOUT]) => ({
    widget,
    kept: kept[widget.id] ?? {},
    onSettings: (next: Record<string, unknown>) => onSettings(widget.id, next),
  })
  const { waiting, late } = mine
  const date = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
  return (
    <MyTasksContext value={mine}>
      <BoardSourcesContext value={sources}>
        <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 px-5 pt-3 pb-2 max-md:px-3">
          <div className="flex min-h-9 items-baseline gap-2.5 pt-1.5 max-md:pr-10">
            <Dialog.Title className="text-heading font-semibold">My day</Dialog.Title>
            <span className="text-muted-foreground text-ui">{date}</span>
          </div>
          <Cell {...cell(LAYOUT.header)} bare />
          <Trouble late={late} />
          {slow && waiting.length > 0 && (
            <p className="text-muted-foreground text-ui" role="status">
              Asking{' '}
              {waiting.length > 2
                ? `${waiting.length} trackers`
                : waiting.map(({ name }) => name).join(' and ')}
              …
            </p>
          )}
        </header>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(20rem,25rem)_minmax(0,1fr)] gap-3 px-5 pb-5 max-md:grid-cols-1 max-md:auto-rows-[27.5rem] max-md:overflow-y-auto max-md:px-3">
          <Cell {...cell(LAYOUT.side)} />
          <Cell {...cell(LAYOUT.main)} />
        </div>
      </BoardSourcesContext>
    </MyTasksContext>
  )
}

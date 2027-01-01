import { useMutation, type UseMutationResult } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { createWorkspace, type Place } from '@/api/auth'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { restoreFocusForKeyboard } from '@/lib/input-modality'
import { switchWorkspace } from '@/lib/workspace'

const actionSchema = z.object({ label: z.string(), url: z.string() })

type Props = { open: boolean; onOpenChange: (open: boolean) => void }

/** Asks for a name and opens the new workspace, or says why there cannot be one more. */
export function NewWorkspace({ open, onOpenChange }: Props) {
  const from = useRef<Element | null>(null)
  const create = useMutation({
    mutationFn: createWorkspace,
    // A full load: nothing read in the workspace before may stay.
    onSuccess: (made) => switchWorkspace(made.id),
  })
  // What was sent cannot be taken back, so the dialog waits for it and for the page it leads to.
  const busy = create.isPending || create.isSuccess
  const change = (next: boolean) => {
    if (busy) return
    create.reset()
    onOpenChange(next)
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        className="sm:max-w-sm"
        // Radix gives the focus back only to a trigger of its own, and there is none here.
        onOpenAutoFocus={() => {
          from.current = document.activeElement
        }}
        onCloseAutoFocus={(event) => {
          restoreFocusForKeyboard(event)
          if (event.defaultPrevented) return
          event.preventDefault()
          if (from.current instanceof HTMLElement) from.current.focus()
        }}
      >
        <Body create={create} busy={busy} onClose={() => change(false)} />
      </DialogContent>
    </Dialog>
  )
}

type BodyProps = {
  create: UseMutationResult<Place, Error, string>
  busy: boolean
  onClose: () => void
}

function Body({ create, busy, onClose }: BodyProps) {
  const [name, setName] = useState('')
  const refused =
    create.error instanceof ApiError && create.error.code === 'workspace_limit'
      ? create.error
      : null
  if (refused) {
    const action = actionSchema.safeParse(refused.details.action).data
    return (
      <>
        <DialogHeader>
          <DialogTitle>New workspace</DialogTitle>
          <DialogDescription className="break-words">{refused.message}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {action && (
            <Button asChild>
              <a href={action.url} target="_blank" rel="noopener noreferrer">
                {action.label}
              </a>
            </Button>
          )}
        </DialogFooter>
      </>
    )
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    create.mutate(name.trim())
  }
  return (
    <form onSubmit={submit} className="contents">
      <DialogHeader>
        <DialogTitle>New workspace</DialogTitle>
        <DialogDescription>
          It has its own boards, people and settings. Nobody else is in it until you invite them.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Input
          aria-label="Name"
          placeholder="Name, for example your team"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            if (create.isError) create.reset()
          }}
          maxLength={64}
          required
        />
        {create.isError && (
          <p role="alert" className="text-destructive text-ui">
            {create.error.message}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!name.trim() || busy}>
          Create
        </Button>
      </DialogFooter>
    </form>
  )
}

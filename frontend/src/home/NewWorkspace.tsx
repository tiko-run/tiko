import { useMutation } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { createWorkspace } from '@/api/auth'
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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
        <Body onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function Body({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('')
  const create = useMutation({
    mutationFn: createWorkspace,
    // A full load: nothing read in the workspace before may stay.
    onSuccess: (made) => switchWorkspace(made.id),
  })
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
          onChange={(event) => setName(event.target.value)}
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
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {/* Stays off while the new workspace loads. */}
        <Button type="submit" disabled={!name.trim() || create.isPending || create.isSuccess}>
          Create
        </Button>
      </DialogFooter>
    </form>
  )
}

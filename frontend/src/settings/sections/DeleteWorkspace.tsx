import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { closeWorkspace, readClosing, type Me } from '@/api/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { loadPage } from '@/lib/page-load'
import { Confirm } from '@/settings/sections/Confirm'
import { Group, Item } from '@/settings/sections/Section'

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Lets the owner delete the open workspace, a part of People and access; not there on a server
 * where people do not create workspaces, nor for the one it came with. */
export function DeleteWorkspace({ me }: { me: Me }) {
  const offered = me.can_create_workspace !== undefined
  const [asking, setAsking] = useState(false)
  const closing = useQuery({ queryKey: ['closing'], queryFn: readClosing, enabled: offered })
  const told = closing.data
  if (!offered || !me.workspace || !told?.allowed) return null
  return (
    <Group title="Delete workspace">
      <Item title="Delete this workspace" hint="You can restore it for 48 hours.">
        <Button
          variant="outline"
          onClick={() => {
            // The question names what is true now, not when Settings were opened.
            void closing.refetch()
            setAsking(true)
          }}
        >
          Delete…
        </Button>
      </Item>
      <Ask
        key={String(asking)}
        open={asking}
        onOpenChange={setAsking}
        name={me.workspace.name}
        boards={told.boards}
        trashed={told.trashed}
        people={told.people}
      />
    </Group>
  )
}

type AskProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  name: string
  boards: number
  trashed: number
  people: number
}

function Ask({ open, onOpenChange, name, boards, trashed, people }: AskProps) {
  const [typed, setTyped] = useState('')
  const remove = useMutation({
    mutationFn: () => closeWorkspace(typed.trim()),
    // A full load: nothing read here may stay, and `/` opens another one or offers this one back.
    onSuccess: () => loadPage('/'),
  })
  const busy = remove.isPending || remove.isSuccess
  const trash = trashed > 0 ? ` and ${trashed} in the trash` : ''
  const others =
    people > 0 ? ` ${count(people, 'other person loses', 'other people lose')} access.` : ''
  return (
    <Confirm
      open={open}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title={`Delete ${name}?`}
      action="Delete"
      pending={busy}
      disabled={typed.trim() !== name}
      onConfirm={() => remove.mutate()}
      field={
        <div className="flex flex-col gap-2">
          <label htmlFor="delete-workspace-name" className="text-ui break-words">
            Type <span className="font-semibold">{name}</span> to confirm
          </label>
          <Input
            id="delete-workspace-name"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoComplete="off"
            spellCheck={false}
            maxLength={64}
          />
          {remove.isError && (
            <p role="alert" className="text-destructive text-ui">
              {remove.error.message}
            </p>
          )}
        </div>
      }
    >
      {`${count(boards, 'board', 'boards')}${trash}, public links and API keys stop working at once.${others} `}
      You can restore it for 48 hours, unless you own as many workspaces as you may by then. After
      that it is erased; backups of the server can hold a copy for longer.
    </Confirm>
  )
}

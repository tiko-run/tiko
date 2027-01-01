import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { renameWorkspace, type Me } from '@/api/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Group, Item } from '@/settings/sections/Section'

/** What the workspace is called, a part of People and access: an invite says it to newcomers. */
export function WorkspaceName({ me }: { me: Me }) {
  const queryClient = useQueryClient()
  const current = me.workspace?.name ?? ''
  const [name, setName] = useState(current)
  const save = useMutation({
    mutationFn: (next: string) => renameWorkspace(next),
    onSuccess: async (saved, sent) => {
      // What was typed while it was being saved stays.
      setName((now) => (now.trim() === sent ? saved.name : now))
      await queryClient.invalidateQueries({ queryKey: ['auth'] })
      toast.success('Workspace renamed')
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    save.mutate(name.trim())
  }
  const changed = name.trim() !== '' && name.trim() !== current
  return (
    <form onSubmit={submit}>
      <Group title="Workspace">
        <Item title="Name" htmlFor="workspace-name" hint="People see it on an invite.">
          <Input
            id="workspace-name"
            className="bg-card w-64"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={64}
            required
          />
          <Button type="submit" variant="outline" disabled={save.isPending || !changed}>
            Rename
          </Button>
        </Item>
        {save.isError && <p className="text-destructive text-ui">{save.error.message}</p>}
      </Group>
    </form>
  )
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { leaveWorkspace, readLeaving, type Me } from '@/api/auth'
import { Button } from '@/components/ui/button'
import { loadPage } from '@/lib/page-load'
import { toastError } from '@/lib/toast'
import { placesOf } from '@/lib/workspace'
import { Confirm } from '@/settings/sections/Confirm'
import { Group, Item } from '@/settings/sections/Section'
import { openSettings } from '@/settings/store'

const LEAVING = ['leaving']

/** The way out of the open workspace, a part of Profile. */
export function LeaveWorkspace({ me }: { me: Me }) {
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState(false)
  const leaving = useQuery({ queryKey: LEAVING, queryFn: readLeaving, enabled: !!me.workspace })
  const leave = useMutation({
    mutationFn: leaveWorkspace,
    // A full load: nothing read here may stay, and `/` opens another workspace or says there is none.
    onSuccess: () => loadPage('/'),
    onError: (error) => {
      setAsking(false)
      toastError(error)
      void leaving.refetch()
    },
  })
  // The question names what is true now, not when Settings were opened.
  const ask = useMutation({
    mutationFn: () =>
      queryClient.fetchQuery({ queryKey: LEAVING, queryFn: readLeaving, staleTime: 0 }),
    onSuccess: (fresh) => setAsking(fresh.owner_id !== me.id),
    onError: toastError,
  })
  const told = leaving.data
  const owner = told?.owner_id === me.id
  // Nobody leaves a demo workspace, nor one where nobody could take it over.
  if (!me.workspace || !told?.owner_id || (owner && told.alone)) return null
  const several = placesOf(me).length > 1
  const named = several ? me.workspace.name : 'the workspace'
  const boards =
    told.boards === 1 ? 'Your board there passes' : `Your ${told.boards} boards there pass`
  return (
    <Group title="Workspace">
      <Item
        title="Leave workspace"
        hint={
          owner
            ? 'You own it. Make someone else the owner first.'
            : `You keep your account${several ? ' and your other workspaces' : ''}.`
        }
      >
        {owner ? (
          <Button variant="outline" onClick={() => openSettings('people')}>
            Choose an owner
          </Button>
        ) : (
          <Button variant="outline" disabled={ask.isPending} onClick={() => ask.mutate()}>
            Leave…
          </Button>
        )}
      </Item>
      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`Leave ${named}?`}
        action="Leave"
        pending={leave.isPending}
        onConfirm={() => leave.mutate()}
      >
        {told.boards > 0 && `${boards} to ${told.owner_name}. `}
        Your API keys and tracker tokens there are deleted. You can come back with an invite link.
      </Confirm>
    </Group>
  )
}

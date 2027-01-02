import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { addService, getMySignIn, removeService } from '@/api/sign-in'
import { noteService } from '@/auth/SignInNotes'
import { isService, ServiceMark, serviceTitle } from '@/auth/services'
import { useService } from '@/auth/useService'
import { Button } from '@/components/ui/button'
import { ConfirmIdentity, needsConfirm, Problem } from '@/settings/sections/ConfirmIdentity'
import { MY_SIGN_IN } from '@/settings/sections/EmailRow'
import { Item } from '@/settings/sections/Section'

/** A service the person signs in with, or can add. One the server no longer offers can still be
 * removed. */
export function ServiceRow({ name, offered = true }: { name: string; offered?: boolean }) {
  const queryClient = useQueryClient()
  const mine = useQuery({ queryKey: MY_SIGN_IN, queryFn: getMySignIn })
  const title = serviceTitle(name)
  const add = useService(addService, (said) =>
    noteService(queryClient, said.added, said.sign_in_error, said.service),
  )
  const remove = useMutation({
    mutationFn: () => removeService(name),
    onSuccess: () => {
      toast.success(`${title} no longer signs you in`)
      void queryClient.invalidateQueries({ queryKey: MY_SIGN_IN })
    },
  })
  if (!mine.data || !isService(name)) return null
  const added = mine.data.services.find((service) => service.name === name)
  if (!added && !offered) return null
  const change = added ? remove : add
  const act = () => (added ? remove.mutate() : add.go(name))
  const confirm = needsConfirm(change.error)
  return (
    // As high as the rows that open, which have no mark beside their words.
    <div className="flex flex-col gap-3 py-1!">
      <Item
        mark={<ServiceMark name={name} />}
        title={title}
        hint={added ? (added.email ?? 'Added') : 'Not added'}
      >
        <Button
          variant={added ? 'ghost' : 'outline'}
          size="sm"
          aria-label={`${added ? 'Remove' : 'Add'} ${title}`}
          disabled={change.isPending || confirm}
          onClick={act}
        >
          {added ? 'Remove' : 'Add'}
        </Button>
      </Item>
      {confirm ? (
        <ConfirmIdentity
          email={mine.data.email}
          hasPassword={mine.data.has_password}
          onDone={act}
        />
      ) : (
        <Problem error={change.error} />
      )}
    </div>
  )
}

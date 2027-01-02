import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { addService, getMySignIn, removeService } from '@/api/sign-in'
import { isService, ServiceMark, serviceTitle } from '@/auth/services'
import { Button } from '@/components/ui/button'
import { leaveFor } from '@/lib/came-back'
import { ConfirmIdentity, needsConfirm, Problem } from '@/settings/sections/ConfirmIdentity'
import { MY_SIGN_IN } from '@/settings/sections/EmailRow'
import { Item } from '@/settings/sections/Section'

/** A service the person signs in with, or can add. */
export function ServiceRow({ name }: { name: string }) {
  const queryClient = useQueryClient()
  const mine = useQuery({ queryKey: MY_SIGN_IN, queryFn: getMySignIn })
  const title = serviceTitle(name)
  const add = useMutation({
    mutationFn: () => addService(name),
    onSuccess: ({ url }) => leaveFor(url),
  })
  const remove = useMutation({
    mutationFn: () => removeService(name),
    onSuccess: () => {
      toast.success(`${title} no longer signs you in`)
      void queryClient.invalidateQueries({ queryKey: MY_SIGN_IN })
    },
  })
  if (!mine.data || !isService(name)) return null
  const added = mine.data.services.find((service) => service.name === name)
  const change = added ? remove : add
  const confirm = needsConfirm(change.error)
  return (
    <div className="flex flex-col gap-3">
      <Item
        mark={<ServiceMark name={name} />}
        title={title}
        hint={added ? (added.email ?? 'Added') : 'Not added'}
      >
        <Button
          variant={added ? 'ghost' : 'outline'}
          size="sm"
          aria-label={`${added ? 'Remove' : 'Add'} ${title}`}
          disabled={change.isPending || confirm || add.isSuccess}
          onClick={() => change.mutate()}
        >
          {added ? 'Remove' : 'Add'}
        </Button>
      </Item>
      {confirm ? (
        <ConfirmIdentity email={mine.data.email} onDone={() => change.mutate()} />
      ) : (
        <Problem error={change.error} />
      )}
    </div>
  )
}

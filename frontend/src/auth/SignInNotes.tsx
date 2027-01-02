import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { serviceRefusal, serviceTitle } from '@/auth/services'
import { takeSaid } from '@/lib/came-back'
import { ERROR_MS } from '@/lib/toast'

/** Says how adding a service went, to someone who is signed in and came back from its page. */
export function SignInNotes() {
  const queryClient = useQueryClient()
  useEffect(() => {
    const [added, why, service] = takeSaid('added', 'sign_in_error', 'service', 'flow')
    if (added) {
      toast.success(`You can sign in with ${serviceTitle(added)} now`)
      void queryClient.invalidateQueries({ queryKey: ['my-sign-in'] })
    }
    if (why) toast.error(serviceRefusal(why, service), { duration: ERROR_MS })
  }, [queryClient])
  return null
}

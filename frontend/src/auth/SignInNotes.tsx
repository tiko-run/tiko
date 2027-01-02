import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { toast } from 'sonner'
import { serviceRefusal, serviceTitle } from '@/auth/services'
import { takeSaid } from '@/lib/came-back'
import { ERROR_MS } from '@/lib/toast'

/** Says how adding a service went, to someone who is signed in. */
export function noteService(
  queryClient: QueryClient,
  added?: string | null,
  why?: string | null,
  service?: string | null,
) {
  if (added) {
    toast.success(`You can sign in with ${serviceTitle(added)} now`)
    void queryClient.invalidateQueries({ queryKey: ['my-sign-in'] })
  }
  if (why) toast.error(serviceRefusal(why, service ?? null), { duration: ERROR_MS })
}

/** The same for a tab that went to the service's page itself and came back as a new page. */
export function SignInNotes() {
  const queryClient = useQueryClient()
  useEffect(() => {
    const [added, why, service] = takeSaid('added', 'sign_in_error', 'service', 'flow')
    noteService(queryClient, added, why, service)
  }, [queryClient])
  return null
}

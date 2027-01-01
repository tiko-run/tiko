import { useMutation, useQueryClient } from '@tanstack/react-query'
import { reopenWorkspace } from '@/api/auth'
import { toastError } from '@/lib/toast'
import { switchWorkspace } from '@/lib/workspace'

/** Brings a deleted workspace back and opens it. */
export function useRestore() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: reopenWorkspace,
    onSuccess: (_, id) => switchWorkspace(id),
    onError: (error) => {
      toastError(error)
      // It may have been erased, or restored in another tab.
      void queryClient.invalidateQueries({ queryKey: ['auth'] })
    },
  })
}

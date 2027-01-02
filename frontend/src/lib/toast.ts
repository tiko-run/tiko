import { toast } from 'sonner'
import { errorAction } from '@/api/client'

// Long enough to read a server's answer or a few failed keys.
export const ERROR_MS = 8000

/** For a mutation's `onError`: shows what went wrong as a toast, with the way out the server
 * offers. */
export function toastError(error: Error) {
  const action = errorAction(error)
  toast.error(error.message, {
    duration: ERROR_MS,
    action: action && {
      label: action.label,
      onClick: () => window.open(action.url, '_blank', 'noopener,noreferrer'),
    },
  })
}

/** Says what was done and offers to take it back, for long enough to reach it. */
export function toastUndo(message: string, undo: () => void, description?: string) {
  toast.success(message, {
    description,
    action: { label: 'Undo', onClick: undo },
    duration: ERROR_MS,
  })
}

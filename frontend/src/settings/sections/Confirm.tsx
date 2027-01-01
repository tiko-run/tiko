import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** What is lost or passes on. */
  children: ReactNode
  /** The verb on the button. */
  action: string
  destructive?: boolean
  /** Holds the button back, such as until a name is typed in `field`. */
  disabled?: boolean
  field?: ReactNode
  pending: boolean
  onConfirm: () => void
}

/** Asks before what Undo cannot bring back. */
export function Confirm({
  open,
  onOpenChange,
  title,
  children,
  action,
  destructive = true,
  disabled = false,
  field,
  pending,
  onConfirm,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="break-words">{title}</DialogTitle>
          <DialogDescription className="break-words">{children}</DialogDescription>
        </DialogHeader>
        {field}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            disabled={pending || disabled}
            onClick={onConfirm}
          >
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

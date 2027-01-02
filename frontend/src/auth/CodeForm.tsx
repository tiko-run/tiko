import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { ApiError } from '@/api/client'
import { enterCode, mailAgain, type CodeStep } from '@/api/sign-in'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

const LENGTH = 6

export function codeMessage(error: Error) {
  if (!(error instanceof ApiError)) return error.message
  if (error.code === 'wrong_code') {
    const left = Number(error.details.left)
    if (left === 0) return 'This code is wrong and no longer works. Ask for a new one.'
    return `This code is wrong. ${left} ${left === 1 ? 'try' : 'tries'} left.`
  }
  if (error.code === 'too_many_attempts') {
    const minutes = Math.ceil((error.retryAfter ?? 60) / 60)
    const wait = minutes < 60 ? `${minutes} min` : `${Math.ceil(minutes / 60)} h`
    return `${error.message.replace(' Try again later.', '')} Try again in ${wait}.`
  }
  return error.message
}

/** The six digits from a letter. The last one sends them. */
export function CodeForm({ step, onDone }: { step: CodeStep; onDone: () => void }) {
  const [code, setCode] = useState('')
  const enter = useMutation({
    mutationFn: (code: string) => enterCode(step.flow, code),
    onSuccess: onDone,
    onError: () => setCode(''),
  })
  const again = useMutation({
    mutationFn: () => mailAgain(step.flow),
    onSuccess: () => enter.reset(),
  })
  const error = again.error ?? enter.error
  const change = (value: string) => {
    // A code is often pasted with a space in the middle or around it.
    const digits = value.replace(/\D/g, '').slice(0, LENGTH)
    setCode(digits)
    if (digits) {
      again.reset()
      enter.reset()
    }
    if (digits.length === LENGTH) enter.mutate(digits)
  }
  return (
    <div className="flex flex-col gap-2">
      <Input
        aria-label="Code"
        className="h-12 text-center font-mono text-display tracking-[0.35em] md:text-display"
        value={code}
        onChange={(event) => change(event.target.value)}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-invalid={enter.isError || undefined}
        readOnly={enter.isPending}
        autoFocus
      />
      {/* Its line is always there, so nothing under it moves when a code is wrong. */}
      <p role="alert" className="text-destructive min-h-5 text-ui">
        {error && codeMessage(error)}
      </p>
      <p className="text-muted-foreground text-ui">
        {again.isSuccess ? (
          'Sent. Only the newest code works.'
        ) : (
          <>
            No letter? Look in spam or{' '}
            <Button
              type="button"
              variant="link"
              size="inline"
              disabled={again.isPending}
              onClick={() => again.mutate()}
            >
              send it again
            </Button>
            .
          </>
        )}
      </p>
    </div>
  )
}

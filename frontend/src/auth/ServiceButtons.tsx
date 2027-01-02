import { useMutation } from '@tanstack/react-query'
import { startService } from '@/api/sign-in'
import { codeMessage } from '@/auth/CodeForm'
import { isService, ServiceMark, serviceTitle } from '@/auth/services'
import { Button } from '@/components/ui/button'
import { leaveFor } from '@/lib/came-back'

/** One button for each service people sign in with on this server. */
export function ServiceButtons({ names }: { names: string[] }) {
  const go = useMutation({ mutationFn: startService, onSuccess: ({ url }) => leaveFor(url) })
  return (
    <>
      {names.filter(isService).map((name) => (
        <Button
          key={name}
          type="button"
          variant="outline"
          // Also once it worked: the page is on its way out.
          disabled={go.isPending || go.isSuccess}
          onClick={() => go.mutate(name)}
        >
          <ServiceMark name={name} />
          Continue with {serviceTitle(name)}
        </Button>
      ))}
      {go.isError && (
        <p role="alert" className="text-destructive text-ui">
          {codeMessage(go.error)}
        </p>
      )}
    </>
  )
}

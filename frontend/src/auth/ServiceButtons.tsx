import { startService } from '@/api/sign-in'
import { codeMessage } from '@/auth/CodeForm'
import { isService, ServiceMark, serviceTitle } from '@/auth/services'
import { Button } from '@/components/ui/button'
import type { Said } from '@/lib/came-back'
import { useService } from '@/auth/useService'

type Props = { names: string[]; invite?: string; onBack: (said: Said) => void }

/** One button for each service people sign in with on this server. */
export function ServiceButtons({ names, invite, onBack }: Props) {
  const service = useService((name) => startService(name, invite), onBack)
  return (
    <>
      {names.filter(isService).map((name) => (
        <Button
          key={name}
          type="button"
          variant="outline"
          disabled={service.isPending}
          onClick={() => service.go(name)}
        >
          <ServiceMark name={name} />
          Continue with {serviceTitle(name)}
        </Button>
      ))}
      {service.error && (
        <p role="alert" className="text-destructive text-ui">
          {codeMessage(service.error)}
        </p>
      )}
    </>
  )
}

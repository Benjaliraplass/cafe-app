import { useState } from 'react'
import { Lock } from 'lucide-react'
import { track } from '@/lib/analytics'
import { subscribeUrl, type BenefitState } from '@/lib/benefit'
import { Button } from '@/components/ui/button'

/** Por qué los beneficios están bloqueados y cómo desbloquearlos. Lo usan la lista y la ficha. */
export function SubscribePanel({
  state,
  email,
  from,
  onRetry,
}: {
  state: BenefitState
  email: string | null
  from: 'beneficios' | 'beneficio'
  onRetry: () => void | Promise<void>
}) {
  const [checking, setChecking] = useState(false)
  const inactive = state === 'inactive_subscription'
  return (
    <section className="flex flex-col gap-4 rounded-[24px] bg-card px-5 py-5">
      <div className="flex flex-col gap-1.5">
        <p className="flex items-center gap-2 text-[17px] font-medium">
          <Lock className="size-[18px]" strokeWidth={1.8} />
          {inactive ? 'Tu suscripción no está activa' : 'Solo para suscriptores'}
        </p>
        <p className="text-[15px] leading-snug text-muted-foreground">
          {inactive ? 'Vuelve a suscribirte a Tostado Club y desbloquea tus beneficios.' : 'Suscríbete a Tostado Club y desbloquea tus beneficios en Dripo.'}
        </p>
      </div>
      <Button asChild>
        <a href={subscribeUrl(from)} target="_blank" rel="noreferrer" onClick={() => track('benefit_subscribe_clicked', { state, from })}>
          {inactive ? 'Volver a suscribirme' : 'Suscribirme a Tostado Club'}
        </a>
      </Button>
      <p className="text-sm leading-snug text-muted-foreground">
        {inactive ? (
          <>
            <span className="font-medium text-foreground">¿La pausaste o tienes un pago pendiente?</span> No necesitas otra suscripción: reactívala o regulariza el pago.
          </>
        ) : (
          <>
            <span className="font-medium text-foreground">¿Ya eres suscriptor?</span> Usa en Dripo el mismo correo de tu suscripción.
            {email && (
              <>
                {' '}
                Entraste con <span className="font-medium break-words text-foreground">{email}</span>.
              </>
            )}
          </>
        )}{' '}
        <button
          type="button"
          disabled={checking}
          className="font-medium text-foreground underline underline-offset-4 disabled:opacity-60"
          onClick={() => {
            setChecking(true)
            Promise.resolve(onRetry()).finally(() => setChecking(false))
          }}
        >
          {checking ? 'Revisando...' : 'Volver a revisar'}
        </button>
      </p>
    </section>
  )
}

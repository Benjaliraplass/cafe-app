import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, Lock, MapPin, WifiOff } from 'lucide-react'
import { getBenefitStatus } from '@/lib/api'
import { track } from '@/lib/analytics'
import { dayLabel, nextMonthName, ruleText, subscribeUrl, weekdayName, type BenefitStatus, type BenefitVenue } from '@/lib/benefit'
import { QrCode } from '@/components/QrCode'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ErrorBox, Eyebrow, Title } from '@/components/primitives'

// El QR vive 75 s en el servidor. Se pide uno nuevo cada 55 s y, si no llega, se oculta a los 70 s
// (contados desde que llegó, para no depender del reloj del teléfono).
const REFRESH_MS = 55_000
const HIDE_MS = 70_000

export function MiCafe() {
  const [status, setStatus] = useState<BenefitStatus | null>(null)
  const [receivedAt, setReceivedAt] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [online, setOnline] = useState(() => navigator.onLine)
  const [, tick] = useState(0)
  const tracked = useRef({ viewed: false, qr: false })

  const load = useCallback(async () => {
    if (!navigator.onLine) return
    try {
      const s = await getBenefitStatus()
      setStatus(s)
      setReceivedAt(Date.now())
      setError(null)
      if (!tracked.current.viewed) {
        tracked.current.viewed = true
        track('benefit_viewed', { state: s.state })
      }
      if (s.state === 'available' && s.qr_url && !tracked.current.qr) {
        tracked.current.qr = true
        track('benefit_qr_shown')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos cargar tu café.')
    }
  }, [])

  useEffect(() => {
    load()
    const onVisible = () => document.visibilityState === 'visible' && load()
    const goOnline = () => {
      setOnline(true)
      load()
    }
    const goOffline = () => setOnline(false)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
    }
  }, [load])

  // Renovación del QR mientras se muestra.
  useEffect(() => {
    if (status?.state !== 'available' || !online) return
    const refresh = setTimeout(load, REFRESH_MS)
    const hide = setTimeout(() => tick((n) => n + 1), HIDE_MS + 50)
    return () => {
      clearTimeout(refresh)
      clearTimeout(hide)
    }
  }, [status, receivedAt, online, load])

  const qrFresh = !!status?.qr_url && Date.now() - receivedAt < HIDE_MS
  return (
    <MiCafeView
      status={status}
      online={online}
      qrFresh={qrFresh}
      error={error}
      onRetry={load}
      onSubscribe={() => track('benefit_subscribe_clicked', { state: status?.state ?? 'unknown' })}
    />
  )
}

export function MiCafeView({
  status,
  online,
  qrFresh,
  error,
  onRetry,
  onSubscribe,
}: {
  status: BenefitStatus | null
  online: boolean
  qrFresh: boolean
  error: string | null
  onRetry: () => void | Promise<void>
  onSubscribe?: () => void
}) {
  const showVenues = !!status && status.state !== 'unavailable' && status.venues.length > 0
  return (
    <div className="flex flex-col gap-6 px-6 pt-4 pb-6">
      <header className="flex flex-col gap-3">
        <Link to="/" className="-ml-2 inline-flex size-10 items-center justify-center rounded-full active:bg-card" aria-label="Volver">
          <ChevronLeft className="size-6" strokeWidth={1.6} />
        </Link>
        <div className="flex flex-col gap-1.5">
          <Eyebrow>Tostado Club</Eyebrow>
          <Title>Mi café</Title>
          <p className="text-[15px] text-muted-foreground">Un café gratis al mes por ser parte de Tostado Club.</p>
          {showVenues && <VenueLine venues={status.venues} />}
        </div>
      </header>

      <MiCafeBody status={status} online={online} qrFresh={qrFresh} error={error} onRetry={onRetry} onSubscribe={onSubscribe} />

      {showVenues && (
        <section className="flex flex-col gap-3">
          <Eyebrow>Dónde canjear</Eyebrow>
          {status.venues.map((v) => (
            <div key={v.name} className="flex items-start gap-3 rounded-2xl bg-card px-4 py-3">
              <MapPin className="mt-0.5 size-5 shrink-0 text-muted-foreground" strokeWidth={1.7} />
              <div className="flex min-w-0 flex-col">
                <span className="text-[15px] font-medium">{v.name}</span>
                {v.address ? (
                  <a
                    href={mapsUrl(v)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm text-muted-foreground underline-offset-4 active:underline"
                  >
                    {v.address}
                  </a>
                ) : (
                  <span className="text-sm text-tertiary">Dirección por confirmar</span>
                )}
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

const mapsUrl = (v: BenefitVenue) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${v.name}, ${v.address}`)}`

/** "Canjéalo en Below MUT · Cómo llegar" bajo el título: dónde canjear sin empujar el QR fuera de la pantalla. */
function VenueLine({ venues }: { venues: BenefitVenue[] }) {
  const one = venues.length === 1 ? venues[0] : null
  const label = (
    <>
      <MapPin className="size-4 shrink-0" strokeWidth={1.7} />
      <span>
        Canjéalo en <span className="font-medium text-foreground">{one ? one.name : `${venues.length} locales`}</span>
        {one?.address && <span> · Cómo llegar</span>}
      </span>
    </>
  )
  return one?.address ? (
    <a href={mapsUrl(one)} target="_blank" rel="noreferrer" className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 active:underline">
      {label}
    </a>
  ) : (
    <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">{label}</p>
  )
}

function MiCafeBody({
  status,
  online,
  qrFresh,
  error,
  onRetry,
  onSubscribe,
}: {
  status: BenefitStatus | null
  online: boolean
  qrFresh: boolean
  error: string | null
  onRetry: () => void | Promise<void>
  onSubscribe?: () => void
}) {
  if (!online && (!status || status.state === 'available')) {
    return (
      <StateCard title="Sin conexión" icon={<WifiOff className="size-5" strokeWidth={1.7} />}>
        Necesitas conexión para mostrar tu código.
      </StateCard>
    )
  }
  if (!status) {
    if (error) {
      return (
        <div className="flex flex-col gap-3">
          <ErrorBox message={error} />
          <Button variant="secondary" onClick={onRetry}>
            Reintentar
          </Button>
        </div>
      )
    }
    return <Skeleton className="h-[380px] w-full rounded-[24px]" />
  }

  const b = status.benefit
  switch (status.state) {
    case 'available':
      return (
        <div className="flex flex-col items-center gap-5 rounded-[24px] bg-card px-6 pt-7 pb-6">
          <div className="flex size-[264px] items-center justify-center rounded-[20px] bg-white p-3">
            {qrFresh && status.qr_url ? (
              <QrCode value={status.qr_url} size={240} label="Código para canjear tu café" />
            ) : (
              <span className="text-sm text-muted-foreground">Actualizando código...</span>
            )}
          </div>
          <p className="text-center text-[15px] leading-snug">
            Muéstrale este código al barista. {b?.description ?? '1 café en base a espresso'}.
          </p>
          <p className="text-center text-xs text-tertiary">El código se renueva solo cada minuto. Un pantallazo no sirve.</p>
        </div>
      )
    case 'redeemed':
      return (
        <StateCard title="Ya canjeado">
          Ya usaste tu café de este mes. Vuelve a estar disponible el 1 de {nextMonthName(status.period ?? '')}.
        </StateCard>
      )
    case 'not_today':
      // Antes de la fecha de inicio el texto de la regla ("todos los días") contradice el "hoy no".
      if (b?.starts_on && status.today && status.today < b.starts_on) {
        const rule = ruleText(b)
        return (
          <StateCard title={`Disponible desde el ${weekdayName(b.starts_on)} ${dayLabel(b.starts_on, Number(status.today.slice(0, 4)))}`}>
            Ese día aparece aquí tu código para mostrárselo al barista.
            {rule !== 'todos los días' && <span className="mt-1 block text-muted-foreground">Después, disponible {rule}.</span>}
          </StateCard>
        )
      }
      return (
        <StateCard title="Hoy no aplica">
          Tu café está disponible {b ? ruleText(b) : 'otro día'}.
          {status.next_date && (
            <span className="mt-1 block text-muted-foreground">
              Próximo día: {weekdayName(status.next_date)} {dayLabel(status.next_date, Number(status.today?.slice(0, 4)))}.
            </span>
          )}
        </StateCard>
      )
    case 'no_subscription':
      return (
        <div className="flex flex-col gap-4">
          <StateCard title="Beneficio bloqueado" icon={<Lock className="size-5" strokeWidth={1.7} />}>
            Para desbloquear tu café gratis del mes, suscríbete a Tostado Club.
            <Button asChild className="mt-4 w-full">
              <a href={subscribeUrl('mi_cafe')} target="_blank" rel="noreferrer" onClick={onSubscribe}>
                Suscribirme a Tostado Club
              </a>
            </Button>
          </StateCard>
          <div className="flex flex-col gap-3 px-1 text-sm leading-snug text-muted-foreground">
            <p>
              <span className="font-medium text-foreground">¿Ya eres suscriptor?</span> Tu cuenta de Dripo tiene que usar el mismo correo de tu suscripción. Hoy entraste con{' '}
              <span className="font-medium text-foreground">{status.email}</span>.
            </p>
            <p>
              <span className="font-medium text-foreground">¿Te acabas de suscribir?</span> Puede tardar unos minutos en aparecer.
            </p>
          </div>
          <RecheckButton onRetry={onRetry} />
        </div>
      )
    case 'inactive_subscription':
      return (
        <div className="flex flex-col gap-4">
          <StateCard title="Beneficio bloqueado" icon={<Lock className="size-5" strokeWidth={1.7} />}>
            Tu suscripción a Tostado Club no está activa. Para desbloquear tu café gratis del mes, vuelve a suscribirte.
            <Button asChild className="mt-4 w-full">
              <a href={subscribeUrl('mi_cafe')} target="_blank" rel="noreferrer" onClick={onSubscribe}>
                Volver a suscribirme
              </a>
            </Button>
          </StateCard>
          <p className="px-1 text-sm leading-snug text-muted-foreground">
            <span className="font-medium text-foreground">¿La pausaste o tienes un pago pendiente?</span> No necesitas otra suscripción: reactívala o regulariza el pago y tu café se desbloquea solo.
          </p>
          <RecheckButton onRetry={onRetry} />
        </div>
      )
    default:
      return <StateCard title="Sin beneficio por ahora">El café gratis no está disponible en este momento.</StateCard>
  }
}

/** Vuelve a pedir el estado (la función `benefit` consulta Ventipay en vivo si no aparece activo). */
function RecheckButton({ onRetry }: { onRetry: () => void | Promise<void> }) {
  const [checking, setChecking] = useState(false)
  return (
    <Button
      variant="secondary"
      disabled={checking}
      onClick={() => {
        setChecking(true)
        Promise.resolve(onRetry()).finally(() => setChecking(false))
      }}
    >
      {checking ? 'Revisando...' : 'Volver a revisar'}
    </Button>
  )
}

function StateCard({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-[24px] bg-card px-5 py-6">
      <div className="flex items-center gap-2">
        {icon}
        <span className="text-[17px] font-medium">{title}</span>
      </div>
      <div className="text-[15px] leading-snug">{children}</div>
    </div>
  )
}

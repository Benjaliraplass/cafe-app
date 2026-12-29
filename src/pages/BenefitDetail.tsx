import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { AtSign, Check, ChevronLeft, Clock, MapPin, WifiOff, X } from 'lucide-react'
import { getBenefit, myBenefits } from '@/lib/api'
import { track } from '@/lib/analytics'
import {
  dayLabel,
  hoursRows,
  isLocked,
  isUpcoming,
  openStatus,
  parseDay,
  ruleText,
  santiagoClock,
  validityText,
  venueLabel,
  weekdayName,
  type BenefitVenue,
  type MyBenefit,
} from '@/lib/benefit'
import { instagramUrl } from '@/lib/geo'
import { useOnVisible } from '@/hooks/useOnVisible'
import { BenefitBadge, VenueCover } from '@/components/BenefitCard'
import { SubscribePanel } from '@/components/SubscribePanel'
import { QrCode } from '@/components/QrCode'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, ErrorBox, Eyebrow, SectionTitle, Spinner, Title } from '@/components/primitives'

/** /beneficios/:slug: qué es, dónde, cuándo y el botón para activarlo (abre el código). */
export function BenefitDetail() {
  const { slug = '' } = useParams()
  const navigate = useNavigate()
  const [benefit, setBenefit] = useState<MyBenefit | null | undefined>(undefined) // undefined = cargando
  const [email, setEmail] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [active, setActive] = useState(false)
  const tracked = useRef(false)

  const load = useCallback(async () => {
    try {
      const r = await getBenefit(slug)
      setBenefit(r.benefit)
      setEmail(r.email)
      setError(null)
      if (!tracked.current) {
        tracked.current = true
        track('benefit_viewed', { slug, state: r.benefit?.state ?? 'unavailable' })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos cargar el beneficio.')
    }
  }, [slug])

  useEffect(() => {
    load()
  }, [load])
  useOnVisible(() => {
    if (!active) load()
  })

  return (
    <>
      <BenefitDetailView
        benefit={benefit}
        email={email}
        error={error}
        onRetry={load}
        onBack={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/beneficios'))}
        onActivate={() => {
          track('benefit_activated', { slug })
          setActive(true)
        }}
      />
      {active && benefit && (
        <QrSheet
          benefit={benefit}
          onClose={() => {
            setActive(false)
            load()
          }}
        />
      )}
    </>
  )
}

export function BenefitDetailView({
  benefit: b,
  email,
  error,
  onRetry,
  onBack,
  onActivate,
}: {
  benefit: MyBenefit | null | undefined
  email: string | null
  error: string | null
  onRetry: () => void | Promise<void>
  onBack: () => void
  onActivate: () => void
}) {
  const back = (
    <button type="button" onClick={onBack} aria-label="Volver" className="flex size-10 items-center justify-center rounded-full bg-background text-foreground active:bg-muted">
      <ChevronLeft className="size-6" strokeWidth={1.6} />
    </button>
  )

  if (!b) {
    return (
      <div className="flex flex-col gap-6 px-4 pt-3 pb-6">
        <div>{back}</div>
        {error ? (
          <div className="flex flex-col gap-3 px-2">
            <ErrorBox message={error} />
            <Button variant="secondary" onClick={onRetry}>
              Reintentar
            </Button>
          </div>
        ) : b === undefined ? (
          <>
            <Skeleton className="aspect-[16/10] w-full rounded-[28px]" />
            <Skeleton className="mx-2 h-24 rounded-2xl" />
            <Skeleton className="mx-2 h-40 rounded-2xl" />
          </>
        ) : (
          <Empty title="Este beneficio ya no está disponible" body="Puede que haya terminado o que todavía no parta. Revisa los que están vigentes." action={<Button asChild><Link to="/beneficios">Ver beneficios</Link></Button>} />
        )}
      </div>
    )
  }

  const locked = isLocked(b)
  const available = b.state === 'available'
  const soon = !locked && isUpcoming(b)
  const place = venueLabel(b.venues)
  const closed = available && b.venues.length === 1 ? openStatus(b.venues[0].hours) : null
  return (
    <div className="flex flex-col gap-8 pb-6">
      <div className="flex flex-col gap-5">
        <VenueCover b={b} className="mx-4 mt-3 aspect-[16/10] rounded-[28px]">
          <div className="absolute top-3 left-3">{back}</div>
        </VenueCover>
        <header className="flex flex-col gap-3 px-6">
          <div className="flex flex-col gap-1.5">
            <Eyebrow>{place}</Eyebrow>
            <Title>{b.name}</Title>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
            <BenefitBadge b={b} className={available ? undefined : 'bg-muted'} />
            {/* Con "Próximamente · 2 de enero" en la etiqueta, la vigencia completa aclara hasta cuándo. */}
            <span>{validityText(b)}</span>
          </div>
        </header>
      </div>

      {locked && (
        <div className="px-6">
          <SubscribePanel state={b.state} email={email} from="beneficio" onRetry={onRetry} />
        </div>
      )}
      {!locked && !available && !soon && (
        <div className="px-6">
          <StateNote b={b} />
        </div>
      )}

      <section className="flex flex-col gap-3 px-6">
        <SectionTitle className="text-[20px]">{b.items.length > 1 ? 'Elige tu café' : 'Qué incluye'}</SectionTitle>
        {b.items.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {b.items.map((i) => (
              <li key={i}>
                <Badge className="px-3.5 py-2 text-sm">{i}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px]">{b.description}</p>
        )}
      </section>

      {/* Ya usado y no vuelve: explicar cómo usarlo solo confunde. */}
      <section className={b.state === 'redeemed' && !b.next_date ? 'hidden' : 'flex flex-col gap-4 px-6'}>
        <SectionTitle className="text-[20px]">Cómo usarlo</SectionTitle>
        <ol className="flex flex-col gap-3.5">
          {[...(locked ? ['Ten tu suscripción a Tostado Club activa, con el mismo correo que usas en Dripo.'] : []), `Ve a ${b.venues.length > 1 ? 'uno de los locales' : place} y pide tu café.`, 'Toca «Activar beneficio» y muestra el código al barista.', 'El barista lo escanea y te entrega el café. Listo.'].map((t, i) => (
            <li key={t} className="flex items-start gap-3">
              <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-[13px] font-medium">
                {i + 1}
              </span>
              <span className="pt-[3px] text-[15px] leading-snug">{t}</span>
            </li>
          ))}
        </ol>
      </section>

      {b.venues.length > 0 && (
        <section className="flex flex-col gap-3 px-6">
          <SectionTitle className="text-[20px]">Dónde</SectionTitle>
          {b.venues.map((v) => (
            <VenueCard key={v.name} v={v} slug={b.slug} />
          ))}
        </section>
      )}

      <section className="flex flex-col gap-3 px-6">
        <SectionTitle className="text-[20px]">Condiciones</SectionTitle>
        <ul className="flex list-disc flex-col gap-1.5 pl-4 text-sm leading-snug text-muted-foreground">
          {conditions(b).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </section>

      {(available || soon) && (
        <>
          {/* Aire para que la barra fija no tape las condiciones. */}
          <div aria-hidden className="h-6" />
          <div data-action-bar className="fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-[max(env(safe-area-inset-bottom),12px)]">
            <div className="glass-solid flex w-full max-w-md flex-col gap-2 rounded-[24px] p-2">
              <p className="px-3 pt-1.5 text-center text-[13px] leading-snug text-muted-foreground">
                {soon ? `Podrás activarlo desde el ${weekdayName(b.starts_on!)} ${dayLabel(b.starts_on!)}.` : closed && !closed.open ? `${closed.text}.` : 'Actívalo en el local. Se usa solo cuando te entregan el café.'}
              </p>
              <Button disabled={soon} onClick={onActivate}>
                Activar beneficio
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

/** Usado o día que no aplica: qué pasa y cuándo se puede. Por comenzar lo dice la barra del botón. */
function StateNote({ b }: { b: MyBenefit }) {
  const refYear = Number(b.today.slice(0, 4))
  const day = (d: string) => `${weekdayName(d)} ${dayLabel(d, refYear)}`
  if (b.state === 'redeemed') {
    return <Note title="Ya usaste este beneficio">{b.next_date ? `Vuelve a estar disponible el ${dayLabel(b.next_date, refYear)}.` : 'Era por una sola vez. Revisa si hay otros vigentes.'}</Note>
  }
  return (
    <Note title="Hoy no aplica">
      Se puede usar {ruleText(b)}.{b.next_date && ` Próximo día: ${day(b.next_date)}.`}
    </Note>
  )
}

function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-[20px] bg-card px-5 py-4">
      <span className="text-[17px] font-medium">{title}</span>
      <span className="text-[15px] leading-snug text-muted-foreground">{children}</span>
    </div>
  )
}

function conditions(b: MyBenefit): string[] {
  const rule = ruleText(b)
  const refYear = Number(b.today.slice(0, 4))
  const oneMonth = !!b.starts_on && !!b.ends_on && b.starts_on.slice(0, 7) === b.ends_on.slice(0, 7)
  return [
    'Exclusivo para suscriptores activos de Tostado Club.',
    oneMonth ? '1 café por persona.' : '1 café por persona al mes.',
    b.starts_on && b.ends_on
      ? `Válido del ${oneMonth ? parseDay(b.starts_on).d : dayLabel(b.starts_on, refYear)} al ${dayLabel(b.ends_on, refYear)}, en el horario del local.`
      : b.ends_on
        ? `Válido hasta el ${dayLabel(b.ends_on, refYear)}, en el horario del local.`
        : 'Válido en el horario del local.',
    ...(rule === 'todos los días' ? [] : [`Se puede usar ${rule}.`]),
    ...(b.terms ?? '').split('\n').map((t) => t.trim()).filter(Boolean),
  ]
}

function VenueCard({ v, slug }: { v: BenefitVenue; slug: string }) {
  const status = openStatus(v.hours)
  const rows = hoursRows(v.hours)
  const today = santiagoClock().dow
  const maps = v.maps_url || (v.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${v.name}, ${v.address}`)}` : null)
  return (
    <div className="flex flex-col gap-4 rounded-[24px] bg-card px-5 py-5">
      <div className="flex flex-col gap-1">
        <span className="text-[17px] font-medium leading-tight">{v.name}</span>
        <span className="text-[15px] text-muted-foreground">{v.address ?? 'Dirección por confirmar'}</span>
      </div>
      {rows.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-border pt-4 text-sm">
          {status && (
            <span className="flex items-center gap-2 font-medium">
              <Clock className="size-4" strokeWidth={1.8} /> {status.text}
            </span>
          )}
          <dl className="flex flex-col gap-1 text-muted-foreground">
            {rows.map((r) => (
              <div key={r.days} className={`flex justify-between gap-4 ${r.dows.includes(today) ? 'font-medium text-foreground' : ''}`}>
                <dt>{r.days}</dt>
                <dd>{r.range}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <div className="flex gap-2">
        {maps && (
          <Button asChild size="sm" variant="outline" className="h-11 flex-1">
            <a href={maps} target="_blank" rel="noreferrer" onClick={() => track('cafe_maps_clicked', { from: 'benefit', slug })}>
              <MapPin strokeWidth={1.8} /> Cómo llegar
            </a>
          </Button>
        )}
        {v.instagram && (
          <Button asChild size="sm" variant="outline" className="h-11 flex-1">
            <a href={instagramUrl(v.instagram)} target="_blank" rel="noreferrer">
              <AtSign strokeWidth={1.8} /> Instagram
            </a>
          </Button>
        )}
      </div>
    </div>
  )
}

// ---------------- Código ----------------

// El QR vive 75 s en el servidor. Se pide uno nuevo cada 55 s y, si no llega, se oculta a los 70 s
// (contados desde que llegó, para no depender del reloj del teléfono).
const REFRESH_MS = 55_000
const HIDE_MS = 70_000
// Con el código en pantalla se pregunta (RPC barata) si el barista ya lo canjeó, para cerrar el ciclo solo.
const POLL_MS = 4_000

function QrSheet({ benefit, onClose }: { benefit: MyBenefit; onClose: () => void }) {
  const { slug } = benefit
  const [qr, setQr] = useState<{ url: string; at: number } | null>(null)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [online, setOnline] = useState(() => navigator.onLine)
  const [, tick] = useState(0)
  const shown = useRef(false)

  const load = useCallback(async () => {
    if (!navigator.onLine) return
    try {
      const r = await getBenefit(slug, true)
      if (r.benefit?.state === 'redeemed') return setDone(true)
      if (!r.qr_url) return setError('Este beneficio no está disponible en este momento.')
      setQr({ url: r.qr_url, at: Date.now() })
      setError(null)
      if (!shown.current) {
        shown.current = true
        track('benefit_qr_shown', { slug })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos generar tu código.')
    }
  }, [slug])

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

  useEffect(() => {
    if (!qr || done || !online) return
    const refresh = setInterval(load, REFRESH_MS)
    const hide = setTimeout(() => tick((n) => n + 1), HIDE_MS + 50)
    const poll = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      myBenefits()
        .then((all) => all.find((b) => b.slug === slug)?.state === 'redeemed' && setDone(true))
        .catch(() => {})
    }, POLL_MS)
    return () => {
      clearInterval(refresh)
      clearTimeout(hide)
      clearInterval(poll)
    }
  }, [qr, done, online, load, slug])

  const fresh = qr && Date.now() - qr.at < HIDE_MS ? qr.url : null
  return <QrSheetView benefit={benefit} qrUrl={fresh} done={done} online={online} error={error} onRetry={load} onClose={onClose} />
}

export function QrSheetView({
  benefit: b,
  qrUrl,
  done,
  online,
  error,
  onRetry,
  onClose,
}: {
  benefit: MyBenefit
  qrUrl: string | null
  done: boolean
  online: boolean
  error: string | null
  onRetry: () => void
  onClose: () => void
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div role="dialog" aria-modal="true" aria-label={`Código de ${b.name}`} className="fixed inset-0 z-50 overflow-y-auto bg-background">
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col px-6 pt-[max(env(safe-area-inset-top),12px)] pb-[max(env(safe-area-inset-bottom),20px)]">
        <div className="flex justify-end">
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Cerrar" className="-mr-2 flex size-11 items-center justify-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring active:bg-card">
            <X className="size-6" strokeWidth={1.6} />
          </button>
        </div>

        {done ? (
          <div role="status" className="flex flex-1 flex-col items-center justify-center gap-5 pb-16 text-center">
            <span className="flex size-20 items-center justify-center rounded-full bg-success text-success-foreground">
              <Check className="size-10" strokeWidth={2} />
            </span>
            <div className="flex flex-col gap-2">
              <Title>Disfruta tu café</Title>
              <p className="text-[15px] text-muted-foreground">Beneficio usado en {venueLabel(b.venues)}.</p>
            </div>
            <div className="flex w-full flex-col gap-2 pt-4">
              <Button onClick={onClose}>Listo</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 pb-10 text-center">
            <div className="flex flex-col gap-1.5">
              <Eyebrow>{venueLabel(b.venues)}</Eyebrow>
              <Title className="text-[28px] leading-[1.15]">Muestra este código al barista</Title>
            </div>
            <div className="flex aspect-square w-full max-w-[304px] items-center justify-center rounded-[28px] border border-border bg-white p-5">
              {!online ? (
                <span className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
                  <WifiOff className="size-6" strokeWidth={1.6} /> Necesitas conexión para mostrar tu código.
                </span>
              ) : error && !qrUrl ? (
                <span className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
                  {error}
                  <Button size="sm" variant="secondary" onClick={onRetry}>
                    Reintentar
                  </Button>
                </span>
              ) : qrUrl ? (
                <QrCode value={qrUrl} size={262} label="Código para usar tu beneficio" />
              ) : (
                <Spinner label="Generando código..." />
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-[17px] leading-snug">{b.description}</p>
              <p className="text-[13px] text-muted-foreground">El código se renueva solo. Un pantallazo no sirve.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

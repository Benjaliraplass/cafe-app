import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { listBenefits } from '@/lib/api'
import { track } from '@/lib/analytics'
import { useOnVisible } from '@/hooks/useOnVisible'
import { groupBenefits, isLocked, type MyBenefit } from '@/lib/benefit'
import { BenefitCard } from '@/components/BenefitCard'
import { SubscribePanel } from '@/components/SubscribePanel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, ErrorBox, Eyebrow, SectionTitle, Title } from '@/components/primitives'

/** /beneficios: todo lo que el usuario puede usar hoy, lo que viene y lo que ya usó. */
export function Benefits() {
  const [benefits, setBenefits] = useState<MyBenefit[] | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const tracked = useRef(false)

  const load = useCallback(async () => {
    try {
      const r = await listBenefits()
      setBenefits(r.benefits)
      setEmail(r.email)
      setError(null)
      if (!tracked.current) {
        tracked.current = true
        track('benefits_viewed', { total: r.benefits.length, available: r.benefits.filter((b) => b.state === 'available').length })
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No pudimos cargar tus beneficios.')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])
  useOnVisible(load)

  return <BenefitsView benefits={benefits} email={email} error={error} onRetry={load} />
}

export function BenefitsView({
  benefits,
  email,
  error,
  onRetry,
}: {
  benefits: MyBenefit[] | null
  email: string | null
  error: string | null
  onRetry: () => void | Promise<void>
}) {
  const locked = benefits?.find(isLocked)
  const { now, upcoming, used } = groupBenefits(benefits ?? [])
  return (
    <div className="flex flex-col gap-7 px-6 pt-4 pb-6">
      <header className="flex flex-col gap-3">
        <Link to="/" className="-ml-2 inline-flex size-10 items-center justify-center rounded-full active:bg-card" aria-label="Volver">
          <ChevronLeft className="size-6" strokeWidth={1.6} />
        </Link>
        <div className="flex flex-col gap-1.5">
          <Eyebrow>Tostado Club</Eyebrow>
          <Title>Beneficios</Title>
          <p className="text-[15px] text-muted-foreground">
            {locked ? 'Café gratis en cafeterías de especialidad para suscriptores.' : 'Por tu suscripción, café gratis en cafeterías de especialidad.'}
          </p>
        </div>
      </header>

      {error && (
        <div className="flex flex-col gap-3">
          <ErrorBox message={error} />
          <Button variant="secondary" onClick={onRetry}>
            Reintentar
          </Button>
        </div>
      )}

      {benefits === null ? (
        !error && (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-[250px] w-full rounded-[24px]" />
            <Skeleton className="h-[250px] w-full rounded-[24px]" />
          </div>
        )
      ) : benefits.length === 0 ? (
        <Empty title="Pronto habrá nuevos beneficios" body="Cada mes sumamos cafeterías. Cuando haya uno disponible lo verás en Inicio." />
      ) : (
        <>
          {locked && <SubscribePanel state={locked.state} email={email} from="beneficios" onRetry={onRetry} />}
          <Group title={upcoming.length || used.length ? (locked ? 'Este mes' : 'Para usar ahora') : null} items={now} />
          <Group title="Próximamente" items={upcoming} />
          <Group title="Ya usados" items={used} />
        </>
      )}
    </div>
  )
}

function Group({ title, items }: { title: string | null; items: MyBenefit[] }) {
  if (items.length === 0) return null
  return (
    <section className="flex flex-col gap-3.5">
      {title && <SectionTitle className="text-[20px]">{title}</SectionTitle>}
      {items.map((b) => (
        <BenefitCard key={b.id} b={b} />
      ))}
    </section>
  )
}

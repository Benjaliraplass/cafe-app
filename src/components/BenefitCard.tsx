import { Link } from 'react-router-dom'
import { Check, Coffee as CoffeeIcon, Lock } from 'lucide-react'
import { photoUrl } from '@/lib/supabase'
import { dayLabel, isLocked, openStatus, stateLabel, validityText, venueLabel, type MyBenefit } from '@/lib/benefit'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** Portada del local: su foto o, si no hay, un fondo oscuro con la taza (nunca una foto que no sea del lugar). */
export function VenueCover({ b, className, children }: { b: Pick<MyBenefit, 'venues'>; className?: string; children?: React.ReactNode }) {
  const src = photoUrl(b.venues.find((v) => v.photo_path)?.photo_path)
  return (
    <div className={cn('relative overflow-hidden bg-foreground', className)}>
      {src ? (
        <img src={src} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />
      ) : (
        <div aria-hidden className="absolute inset-0 flex items-center justify-center bg-[linear-gradient(135deg,#6b5c4d_0%,#2a2421_100%)] text-white/25">
          <CoffeeIcon className="size-16" strokeWidth={1.2} />
        </div>
      )}
      {children}
    </div>
  )
}

/** Etiqueta de estado. Va sobre la portada (fondo sólido para que se lea con cualquier foto) o suelta. */
export function BenefitBadge({ b, className }: { b: MyBenefit; className?: string }) {
  const available = b.state === 'available'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap',
        available ? 'bg-foreground text-background' : 'bg-background text-foreground',
        className,
      )}
    >
      {isLocked(b) && <Lock className="size-3" strokeWidth={2} />}
      {b.state === 'redeemed' && <Check className="size-3" strokeWidth={2.4} />}
      {stateLabel(b)}
    </span>
  )
}

/** Tarjeta de un beneficio: portada, local, qué es y hasta cuándo. Toda la tarjeta lleva a su ficha. */
export function BenefitCard({ b, className }: { b: MyBenefit; className?: string }) {
  const used = b.state === 'redeemed'
  const open = b.state === 'available' && b.venues.length === 1 ? openStatus(b.venues[0].hours) : null
  const meta = used ? (b.next_date ? `Vuelve el ${dayLabel(b.next_date, Number(b.today.slice(0, 4)))}` : 'Gracias por pasar') : [validityText(b), open && (open.open ? 'Abierto ahora' : 'Cerrado ahora')].filter(Boolean).join(' · ')
  return (
    <Link
      to={`/beneficios/${b.slug}`}
      className={cn('flex snap-start flex-col gap-3 rounded-[24px] bg-card p-2.5 transition-transform active:scale-[0.985]', className)}
    >
      <VenueCover b={b} className={cn('aspect-[2/1] w-full rounded-[16px]', used && 'opacity-60')}>
        <BenefitBadge b={b} className="absolute top-2.5 left-2.5" />
      </VenueCover>
      <div className="flex flex-col gap-0.5 px-1.5 pb-1.5">
        <span className="eyebrow truncate text-[10px]">{venueLabel(b.venues)}</span>
        <span className="text-[18px] font-medium leading-snug tracking-[-0.01em]">{b.name}</span>
        <span className="text-sm text-muted-foreground">{meta}</span>
      </div>
      {/* Parece botón, pero el enlace es la tarjeta completa. El canje se activa en la ficha. */}
      <span className={cn(buttonVariants({ variant: b.state === 'available' ? 'default' : 'outline', size: 'sm' }), 'mt-auto w-full')}>
        {b.state === 'available' ? 'Canjear' : 'Ver más'}
      </span>
    </Link>
  )
}

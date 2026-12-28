// Admin -> Beneficios: los beneficios (contenido, fechas, locales), los locales (ficha y contraseña) y los canjes del mes.
// Todo lo escribe RLS (is_admin()) o RPC que exigen admin; aquí no se decide nada sobre canjes.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, ChevronLeft, RefreshCw } from 'lucide-react'
import {
  adminBenefitAttempts,
  adminBenefitRedemptions,
  adminSetVenuePassword,
  adminVenueStatus,
  adminVentipaySummary,
  adminVoidRedemption,
  benefitRuleDates,
  listBenefitsAdmin,
  listPartnerVenues,
  saveBenefit,
  slugify,
  syncVentipayNow,
  uploadVenuePhoto,
  upsertPartnerVenue,
  type AdminBenefit,
  type AdminRedemption,
  type PartnerVenue,
  type VenueStatus,
  type VentipaySummary,
} from '@/lib/api'
import { MONTHS, RULE_PRESETS, WEEKDAY_SHORT, dayLabel, parseDay, periodLabel, santiagoPeriod, type VenueHours } from '@/lib/benefit'
import { imageToJpegBase64 } from '@/lib/image'
import { photoUrl } from '@/lib/supabase'
import { Button } from '@/components/ui/button'
import { Chip } from '@/components/ui/chip'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { ErrorBox, Field, Photo, SectionTitle, Spinner, StatTile } from '@/components/primitives'

type Sub = 'beneficios' | 'locales' | 'canjes'

export function AdminBenefits({ userId }: { userId: string }) {
  const [sub, setSub] = useState<Sub>('beneficios')
  const [venues, setVenues] = useState<PartnerVenue[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const loadVenues = () => listPartnerVenues().then(setVenues).catch((e) => setError(e.message))
  useEffect(() => {
    loadVenues()
  }, [])

  return (
    <div className="flex flex-col gap-6">
      <div className="flex gap-2">
        <Chip active={sub === 'beneficios'} onClick={() => setSub('beneficios')}>
          Beneficios
        </Chip>
        <Chip active={sub === 'locales'} onClick={() => setSub('locales')}>
          Locales
        </Chip>
        <Chip active={sub === 'canjes'} onClick={() => setSub('canjes')}>
          Canjes
        </Chip>
      </div>
      <ErrorBox message={error} />
      {venues === null ? (
        <Spinner />
      ) : (
        <>
          {sub === 'beneficios' && <BenefitsAdmin venues={venues} />}
          {sub === 'locales' && <VenuesAdmin userId={userId} venues={venues} onChange={loadVenues} />}
          {sub === 'canjes' && <RedemptionsAdmin venues={venues} />}
        </>
      )}
    </div>
  )
}

// ---------------- Beneficios ----------------

/** Hoy en Santiago (YYYY-MM-DD). */
function santiagoToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date())
}

const toggle = (xs: number[], x: number) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x].sort((a, b) => a - b))

export type BenefitForm = Omit<AdminBenefit, 'id'> & { id?: string }

const emptyBenefit: BenefitForm = {
  slug: '',
  name: 'Café gratis',
  description: '1 café en base a espresso',
  items: [],
  terms: null,
  active: false,
  weekdays: [],
  occurrences: [],
  starts_on: null,
  ends_on: null,
  visible_from: null,
  venue_ids: [],
}

/** En qué está un beneficio hoy, con la misma precedencia que la base (apagado, terminado, fechas). */
export function adminBenefitStatus(b: Pick<AdminBenefit, 'active' | 'starts_on' | 'ends_on' | 'visible_from'>, today = santiagoToday()): string {
  const y = Number(today.slice(0, 4))
  if (!b.active) return 'Apagado'
  if (b.ends_on && today > b.ends_on) return `Terminó el ${dayLabel(b.ends_on, y)}`
  if (b.visible_from && today < b.visible_from) return `Programado: se muestra el ${dayLabel(b.visible_from, y)}`
  if (b.starts_on && today < b.starts_on) return `Anunciado: parte el ${dayLabel(b.starts_on, y)}`
  return b.ends_on ? `Vigente hasta el ${dayLabel(b.ends_on, y)}` : 'Vigente'
}

function BenefitsAdmin({ venues }: { venues: PartnerVenue[] }) {
  const [benefits, setBenefits] = useState<AdminBenefit[] | null>(null)
  const [editing, setEditing] = useState<BenefitForm | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = () => listBenefitsAdmin().then(setBenefits).catch((e) => setError(e.message))
  useEffect(() => {
    load()
  }, [])

  if (editing) {
    return (
      <BenefitEditor
        key={editing.id ?? 'new'}
        initial={editing}
        venues={venues}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null)
          load()
        }}
      />
    )
  }
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <SectionTitle>Beneficios</SectionTitle>
          <p className="text-sm text-muted-foreground">Cada uno da 1 canje por persona al mes. Pueden correr varios a la vez.</p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setEditing(emptyBenefit)}>
          Nuevo
        </Button>
      </div>
      <ErrorBox message={error} />
      {benefits === null ? (
        !error && <Spinner />
      ) : benefits.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay beneficios creados.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {benefits.map((b) => (
            <li key={b.id} className="flex flex-col gap-3 rounded-[20px] bg-card p-4">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="text-[17px] font-medium leading-tight">
                  {b.name} · {venues.filter((v) => b.venue_ids.includes(v.id)).map((v) => v.name).join(', ') || 'sin local'}
                </span>
                <span className="text-sm text-muted-foreground">{adminBenefitStatus(b)}</span>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setEditing(b)}>
                  Editar
                </Button>
                {/* Mismo contenido para otro mes u otro local: nace apagado y sin fechas. */}
                <Button size="sm" variant="ghost" onClick={() => setEditing({ ...b, id: undefined, slug: '', active: false, starts_on: null, ends_on: null, visible_from: null })}>
                  Duplicar
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function BenefitEditor({ initial, venues, onClose, onSaved }: { initial: BenefitForm; venues: PartnerVenue[]; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<BenefitForm>(initial)
  // Texto crudo mientras se escribe: separar por comas en cada tecla impediría escribir la coma.
  const [itemsText, setItemsText] = useState(initial.items.join(', '))
  const [preview, setPreview] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Vista previa de los próximos 2 meses (desde el 1 del mes actual), calculada por la misma función que valida.
  const ruleKey = JSON.stringify([form.weekdays, form.occurrences, form.starts_on, form.ends_on])
  useEffect(() => {
    const today = santiagoToday()
    // Desde el mes en curso o, si parte después, desde el mes en que parte.
    const first = form.starts_on && form.starts_on > today ? form.starts_on : today
    const from = `${first.slice(0, 7)}-01`
    const id = setTimeout(() => {
      benefitRuleDates(from, 62, form)
        .then((ds) => setPreview(ds.filter((d) => d.slice(0, 7) <= nextPeriod(first.slice(0, 7)))))
        .catch((e) => setError(e.message))
    }, 250)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ruleKey])

  const set = (patch: Partial<BenefitForm>) => setForm({ ...form, ...patch })
  const presetKey = RULE_PRESETS.find((p) => sameRule(p.rule, form))?.key
  const datesOk = !form.starts_on || !form.ends_on || form.ends_on >= form.starts_on

  return (
    <section className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onClose} aria-label="Volver a los beneficios" className="-ml-2 flex size-10 items-center justify-center rounded-full active:bg-card">
          <ChevronLeft className="size-6" strokeWidth={1.6} />
        </button>
        <div className="flex flex-col">
          <SectionTitle>{form.id ? 'Editar beneficio' : 'Nuevo beneficio'}</SectionTitle>
          <p className="text-sm text-muted-foreground">{adminBenefitStatus(form)}</p>
        </div>
      </div>

      <Field label="Estado" hint="Apagado: nadie lo ve ni puede canjearlo.">
        <div className="flex gap-2">
          <Chip active={form.active} onClick={() => set({ active: true })}>
            Activo
          </Chip>
          <Chip active={!form.active} onClick={() => set({ active: false })}>
            Apagado
          </Chip>
        </div>
      </Field>

      <Field label="Locales donde se canjea" hint={venues.length ? undefined : 'Primero crea el local en la pestaña Locales.'}>
        <div className="flex flex-wrap gap-2">
          {venues.map((v) => (
            <Chip
              key={v.id}
              active={form.venue_ids.includes(v.id)}
              onClick={() => set({ venue_ids: form.venue_ids.includes(v.id) ? form.venue_ids.filter((x) => x !== v.id) : [...form.venue_ids, v.id] })}
            >
              {v.name}
              {!v.active && ' (inactivo)'}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label="Nombre" hint="Corto. El local se muestra aparte.">
        <Input value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label="Qué puede elegir (opcional)" hint="Separado por comas: Espresso, Americano, Flat white.">
        <Input value={itemsText} onChange={(e) => setItemsText(e.target.value)} />
      </Field>
      <Field label="Descripción" hint="La ve el barista al escanear y el cliente bajo su código.">
        <Textarea rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} />
      </Field>
      <Field label="Condiciones extra (opcional)" hint="Una por línea. Suscripción, límite y fechas ya se muestran solas.">
        <Textarea rows={2} value={form.terms ?? ''} onChange={(e) => set({ terms: e.target.value || null })} />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Se usa desde">
          <Input type="date" value={form.starts_on ?? ''} onChange={(e) => set({ starts_on: e.target.value || null })} />
        </Field>
        <Field label="Hasta (inclusive)">
          <Input type="date" value={form.ends_on ?? ''} onChange={(e) => set({ ends_on: e.target.value || null })} />
        </Field>
      </div>
      {!datesOk && <p className="-mt-3 text-sm text-destructive">La fecha de término es anterior al inicio.</p>}
      <Field label="Se muestra desde (opcional)" hint="Vacío: se ve apenas lo actives y, si todavía no parte, aparece en «Próximamente».">
        <Input type="date" value={form.visible_from ?? ''} onChange={(e) => set({ visible_from: e.target.value || null })} />
      </Field>

      <Field label="Regla de días">
        <div className="flex flex-wrap gap-2">
          {RULE_PRESETS.map((p) => (
            <Chip key={p.key} active={presetKey === p.key} onClick={() => set({ ...p.rule })}>
              {p.label}
            </Chip>
          ))}
        </div>
      </Field>
      <Field label="Días de la semana" hint="Ninguno marcado = todos.">
        <div className="flex flex-wrap gap-2">
          {WEEKDAY_SHORT.map((d, i) => (
            <Chip key={d} active={form.weekdays.includes(i + 1)} onClick={() => set({ weekdays: toggle(form.weekdays, i + 1) })}>
              {d}
            </Chip>
          ))}
        </div>
      </Field>
      <Field label="Semana del mes" hint="1.º = días 1 al 7, 2.º = 8 al 14... Ninguna marcada = todas.">
        <div className="flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5].map((o) => (
            <Chip key={o} active={form.occurrences.includes(o)} onClick={() => set({ occurrences: toggle(form.occurrences, o) })}>
              {o}.º
            </Chip>
          ))}
        </div>
      </Field>
      <div className="flex flex-col gap-3 rounded-2xl bg-card px-4 py-4">
        <span className="text-[15px] font-medium">Días válidos en los próximos 2 meses</span>
        {preview === null ? <Spinner /> : <RulePreview dates={preview} />}
      </div>

      <ErrorBox message={error} />
      {form.active && form.venue_ids.length === 0 && <p className="text-sm text-destructive">Elige al menos un local para activarlo.</p>}
      <Button
        disabled={saving || !form.name.trim() || !datesOk || (form.active && form.venue_ids.length === 0)}
        onClick={async () => {
          setSaving(true)
          setError(null)
          try {
            const venueName = venues.find((v) => v.id === form.venue_ids[0])?.name ?? form.name
            await saveBenefit({
              id: form.id,
              slug: form.slug || slugify(`${venueName} ${periodLabel((form.starts_on ?? santiagoToday()).slice(0, 7))}`),
              name: form.name.trim(),
              description: form.description.trim() || '1 café en base a espresso',
              items: itemsText.split(',').map((i) => i.trim()).filter(Boolean),
              terms: form.terms?.trim() || null,
              active: form.active,
              weekdays: form.weekdays,
              occurrences: form.occurrences,
              starts_on: form.starts_on,
              ends_on: form.ends_on,
              visible_from: form.visible_from,
              venue_ids: form.venue_ids,
            })
            onSaved()
          } catch (e) {
            setError(e instanceof Error ? e.message : 'No se pudo guardar')
            setSaving(false)
          }
        }}
      >
        {saving ? 'Guardando...' : form.id ? 'Guardar beneficio' : 'Crear beneficio'}
      </Button>
    </section>
  )
}

function sameRule(a: { weekdays: number[]; occurrences: number[] }, b: { weekdays: number[]; occurrences: number[] }) {
  const eq = (x: number[], y: number[]) => x.length === y.length && [...x].sort().every((v, i) => v === [...y].sort()[i])
  return eq(a.weekdays, b.weekdays) && eq(a.occurrences, b.occurrences)
}

function nextPeriod(p: string): string {
  const [y, m] = p.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

export function RulePreview({ dates }: { dates: string[] }) {
  const byMonth = new Map<string, string[]>()
  for (const d of dates) byMonth.set(d.slice(0, 7), [...(byMonth.get(d.slice(0, 7)) ?? []), d])
  if (byMonth.size === 0) return <p className="text-sm text-destructive">Ningún día válido en este período.</p>
  return (
    <div className="flex flex-col gap-3">
      {[...byMonth.entries()].map(([month, ds]) => {
        const { y, m } = parseDay(`${month}-01`)
        return (
          <div key={month} className="flex flex-col gap-1.5">
            <span className="eyebrow text-[10px]">
              {MONTHS[m - 1]} {y} · {ds.length} {ds.length === 1 ? 'día' : 'días'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {ds.map((d) => {
                const dow = (new Date(Date.UTC(y, m - 1, parseDay(d).d)).getUTCDay() + 6) % 7
                return (
                  <span key={d} className="rounded-full bg-background px-2.5 py-1 text-[13px]">
                    {WEEKDAY_SHORT[dow]} {parseDay(d).d}
                  </span>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// ---------------- Locales ----------------

function VenuesAdmin({ userId, venues, onChange }: { userId: string; venues: PartnerVenue[]; onChange: () => void }) {
  const [status, setStatus] = useState<VenueStatus[]>([])
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const loadStatus = () => adminVenueStatus().then(setStatus).catch(() => {})
  useEffect(() => {
    loadStatus()
  }, [])

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <SectionTitle>Locales</SectionTitle>
          <p className="text-sm text-muted-foreground">Cada local entra a dripocoffee.com/barista con su propia contraseña.</p>
        </div>
        {editing !== 'new' && (
          <Button size="sm" variant="secondary" onClick={() => setEditing('new')}>
            Nuevo
          </Button>
        )}
      </div>
      {editing === 'new' && (
        <VenueForm
          userId={userId}
          onDone={() => {
            setEditing(null)
            onChange()
            loadStatus()
          }}
        />
      )}
      <ul className="flex flex-col gap-3">
        {venues.map((v) => {
          const st = status.find((s) => s.venue_id === v.id)
          return (
            <li key={v.id} className="flex flex-col gap-3 rounded-[20px] bg-card p-4">
              {editing === v.id ? (
                <VenueForm
                  userId={userId}
                  venue={v}
                  status={st}
                  onDone={() => {
                    setEditing(null)
                    onChange()
                    loadStatus()
                  }}
                />
              ) : (
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-[17px] font-medium leading-tight">
                      {v.name}
                      {!v.active && <span className="text-sm text-muted-foreground"> · inactivo</span>}
                    </span>
                    <span className="text-sm text-muted-foreground">{v.address || 'Sin dirección'}</span>
                    <span className={`text-[13px] ${st?.has_password ? 'text-muted-foreground' : 'text-destructive'}`}>
                      {st?.has_password ? `Contraseña definida · ${st.active_sessions} ${st.active_sessions === 1 ? 'teléfono' : 'teléfonos'} con sesión` : 'Sin contraseña: no puede canjear'}
                    </span>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setEditing(v.id)}>
                    Editar
                  </Button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function VenueForm({ userId, venue, status, onDone }: { userId: string; venue?: PartnerVenue; status?: VenueStatus; onDone: () => void }) {
  const [name, setName] = useState(venue?.name ?? '')
  const [address, setAddress] = useState(venue?.address ?? '')
  const [instagram, setInstagram] = useState(venue?.instagram ?? '')
  const [mapsUrl, setMapsUrl] = useState(venue?.maps_url ?? '')
  const [hours, setHours] = useState<VenueHours>(venue?.hours ?? {})
  const [photo, setPhoto] = useState(venue?.photo_path ?? null)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [active, setActive] = useState(venue?.active ?? true)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const hoursOk = Object.values(hours).every(([a, z]) => a && z && a < z)
  const mapsOk = !mapsUrl.trim() || /^https:\/\//.test(mapsUrl.trim())

  async function pickPhoto(file: File | undefined) {
    if (!file) return
    setUploading(true)
    setError(null)
    try {
      const { blob } = await imageToJpegBase64(file, 1280, 0.85)
      setPhoto(await uploadVenuePhoto(userId, blob))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo subir la foto')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="relative">
        <Photo src={photoUrl(photo)} className="aspect-[2/1] w-full rounded-[16px]" />
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => pickPhoto(e.target.files?.[0])} />
        <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="absolute right-3 bottom-3 flex items-center gap-1.5 rounded-full bg-background px-3 py-2 text-xs font-medium">
          <Camera className="size-3.5" /> {uploading ? 'Subiendo...' : photo ? 'Cambiar foto' : 'Agregar foto'}
        </button>
      </div>
      <Field label="Nombre">
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Dirección" hint="La ve el cliente en la ficha del beneficio.">
        <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Av. Apoquindo 2730, Las Condes" />
      </Field>
      <Field label="Enlace de Google Maps (opcional)" hint={mapsOk ? 'Sin enlace, «Cómo llegar» busca la dirección.' : 'Tiene que empezar con https://'}>
        <Input type="url" inputMode="url" value={mapsUrl} onChange={(e) => setMapsUrl(e.target.value)} />
      </Field>
      <Field label="Instagram (opcional)">
        <Input value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="andariegocoffee.cl" autoCapitalize="none" />
      </Field>
      <Field label="Horario" hint={hoursOk ? 'Informativo: no bloquea el canje. Sin ningún día marcado, no se muestra.' : 'Revisa las horas: el cierre va después de la apertura.'}>
        <div className="flex flex-col gap-2">
          {WEEKDAY_SHORT.map((d, i) => {
            const k = String(i + 1)
            const h = hours[k]
            const setDay = (v: [string, string] | null) => {
              const next = { ...hours }
              if (v) next[k] = v
              else delete next[k]
              setHours(next)
            }
            return (
              <div key={d} className="flex min-h-10 items-center gap-2">
                <Chip active={!!h} className="w-14 justify-center px-0" onClick={() => setDay(h ? null : (hours[String(i)] ?? ['09:00', '18:00']))}>
                  {d}
                </Chip>
                {h ? (
                  <>
                    <Input type="time" aria-label={`${d}: abre`} className="h-10 min-w-0 flex-1 px-3" value={h[0]} onChange={(e) => setDay([e.target.value, h[1]])} />
                    <Input type="time" aria-label={`${d}: cierra`} className="h-10 min-w-0 flex-1 px-3" value={h[1]} onChange={(e) => setDay([h[0], e.target.value])} />
                  </>
                ) : (
                  <span className="text-sm text-muted-foreground">Cerrado</span>
                )}
              </div>
            )
          })}
        </div>
      </Field>
      <Field label="Estado">
        <div className="flex gap-2">
          <Chip active={active} onClick={() => setActive(true)}>
            Activo
          </Chip>
          <Chip active={!active} onClick={() => setActive(false)}>
            Inactivo
          </Chip>
        </div>
      </Field>
      <Field
        label={status?.has_password ? 'Nueva contraseña (opcional)' : 'Contraseña del local'}
        hint={status?.has_password ? 'Al cambiarla se cierran las sesiones abiertas en los teléfonos del local.' : 'Mínimo 8 caracteres. Distinta a la de otros locales.'}
      >
        <Input type="text" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <ErrorBox message={error} />
      <div className="flex gap-2">
        <Button
          className="flex-1"
          disabled={busy || uploading || !hoursOk || !mapsOk || !name.trim() || (password.length > 0 && password.length < 8)}
          onClick={async () => {
            setBusy(true)
            setError(null)
            try {
              const v = await upsertPartnerVenue({
                id: venue?.id,
                name,
                address,
                instagram,
                maps_url: mapsUrl,
                photo_path: photo,
                hours: Object.keys(hours).length ? hours : null,
                active,
              })
              if (password) await adminSetVenuePassword(v.id, password)
              onDone()
            } catch (e) {
              setError(e instanceof Error ? e.message : 'No se pudo guardar')
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? 'Guardando...' : 'Guardar'}
        </Button>
        <Button variant="ghost" onClick={onDone} disabled={busy}>
          Cancelar
        </Button>
      </div>
    </div>
  )
}

// ---------------- Canjes ----------------

const ATTEMPT_LABELS: Record<string, string> = {
  redeemed: 'Ya lo usó este mes',
  not_today: 'Hoy no aplica',
  no_subscription: 'Correo sin suscripción',
  inactive_subscription: 'Suscripción no activa',
  expired_code: 'Código vencido',
  invalid_code: 'Código no válido',
  wrong_venue: 'Local no asociado',
  unavailable: 'Beneficio apagado',
  check_expired: 'Confirmó tarde (más de 3 min)',
  session_invalid: 'Sesión del local cerrada',
  verify_failed: 'Ventipay no respondió',
  invalid: 'Confirmación no válida',
}

function lastPeriods(n: number): string[] {
  const out = [santiagoPeriod()]
  while (out.length < n) {
    const [y, m] = out[out.length - 1].split('-').map(Number)
    out.push(m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`)
  }
  return out
}

const fmtDateTime = (iso: string) =>
  new Intl.DateTimeFormat('es-CL', { timeZone: 'America/Santiago', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

function RedemptionsAdmin({ venues }: { venues: PartnerVenue[] }) {
  const periods = useMemo(() => lastPeriods(12), [])
  const [period, setPeriod] = useState(periods[0])
  const [venueId, setVenueId] = useState<string>('')
  const [rows, setRows] = useState<AdminRedemption[] | null>(null)
  const [attempts, setAttempts] = useState<{ stage: string; reason: string; n: number }[]>([])
  const [summary, setSummary] = useState<VentipaySummary | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = () => {
    setRows(null)
    adminBenefitRedemptions(period, venueId || null)
      .then(setRows)
      .catch((e) => setError(e.message))
    adminBenefitAttempts(period).then(setAttempts).catch(() => {})
  }
  useEffect(load, [period, venueId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    adminVentipaySummary().then(setSummary).catch(() => {})
  }, [])

  const valid = (rows ?? []).filter((r) => !r.voided_at)
  const perVenue = venues
    .map((v) => ({ name: v.name, n: valid.filter((r) => r.venue_id === v.id).length }))
    .filter((v) => v.n > 0 || !venueId)
  const rejected = attempts.filter((a) => a.reason !== 'ok')

  return (
    <section className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Mes">
          <Select value={period} onChange={(e) => setPeriod(e.target.value)}>
            {periods.map((p) => (
              <option key={p} value={p}>
                {periodLabel(p)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Local">
          <Select value={venueId} onChange={(e) => setVenueId(e.target.value)}>
            <option value="">Todos</option>
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <ErrorBox message={error} />
      {rows === null ? (
        <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <StatTile value={String(valid.length)} label={`canjes en ${periodLabel(period)}`} />
            <StatTile value={String(rows.length - valid.length)} label="anulados" />
          </div>
          {perVenue.length > 1 && (
            <div className="flex flex-col gap-1 rounded-2xl bg-card px-4 py-3 text-sm">
              {perVenue.map((v) => (
                <div key={v.name} className="flex justify-between">
                  <span>{v.name}</span>
                  <span className="font-medium">{v.n}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between">
            <SectionTitle className="text-[18px]">Canjes</SectionTitle>
            <Button size="sm" variant="outline" disabled={rows.length === 0} onClick={() => downloadCsv(rows, period)}>
              Descargar CSV
            </Button>
          </div>
          {rows.length === 0 ? (
            <p className="rounded-2xl bg-card px-4 py-4 text-sm text-muted-foreground">Sin canjes este mes.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {rows.map((r) => (
                <li key={r.id} className={`flex items-start justify-between gap-3 rounded-2xl bg-card px-4 py-3 ${r.voided_at ? 'opacity-60' : ''}`}>
                  <div className="flex min-w-0 flex-col">
                    <span className="text-[15px] font-medium">{r.display_name}</span>
                    <span className="truncate text-[13px] text-muted-foreground">{r.email ?? 'Sin correo'}</span>
                    <span className="text-[13px] text-muted-foreground">
                      {fmtDateTime(r.redeemed_at)} · {r.venue_name}
                    </span>
                    {r.voided_at && <span className="text-[13px] text-destructive">Anulado: {r.void_reason}</span>}
                  </div>
                  {!r.voided_at && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        const reason = prompt('Motivo de la anulación (el cliente recupera su beneficio del mes):')
                        if (!reason?.trim()) return
                        try {
                          await adminVoidRedemption(r.id, reason.trim())
                          load()
                        } catch (e) {
                          setError(e instanceof Error ? e.message : 'No se pudo anular')
                        }
                      }}
                    >
                      Anular
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}

          {rejected.length > 0 && (
            <div className="flex flex-col gap-2">
              <SectionTitle className="text-[18px]">Rechazos del mes</SectionTitle>
              <div className="flex flex-col gap-1 rounded-2xl bg-card px-4 py-3 text-sm">
                {rejected.map((a) => (
                  <div key={`${a.stage}-${a.reason}`} className="flex justify-between gap-3">
                    <span>
                      {ATTEMPT_LABELS[a.reason] ?? a.reason}
                      {a.stage === 'confirm' && <span className="text-muted-foreground"> (al entregar)</span>}
                    </span>
                    <span className="font-medium">{a.n}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <div className="flex flex-col gap-3 rounded-2xl bg-card px-4 py-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[15px] font-medium">Suscriptores Ventipay</span>
          <Button
            size="sm"
            variant="secondary"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true)
              setSyncMsg(null)
              try {
                const r = await syncVentipayNow()
                setSyncMsg(`${r.active} activos, ${r.allowlist_added} correos nuevos en la lista de acceso.`)
                setSummary(await adminVentipaySummary())
              } catch (e) {
                setSyncMsg(e instanceof Error ? e.message : 'No se pudo sincronizar')
              } finally {
                setSyncing(false)
              }
            }}
          >
            <RefreshCw className={`size-4 ${syncing ? 'animate-spin' : ''}`} strokeWidth={1.8} />
            {syncing ? 'Sincronizando' : 'Sincronizar ahora'}
          </Button>
        </div>
        {summary && (
          <p className="text-sm text-muted-foreground">
            {summary.active} activos · última sincronización {summary.last_sync_at ? fmtDateTime(summary.last_sync_at) : 'nunca'} · {summary.allowlist_ventipay} correos agregados a la lista de acceso
          </p>
        )}
        {syncMsg && <p className="text-sm">{syncMsg}</p>}
      </div>
    </section>
  )
}

function downloadCsv(rows: AdminRedemption[], period: string) {
  const esc = (v: string | null | undefined) => {
    const s = v ?? ''
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const header = ['fecha', 'mes', 'local', 'beneficio', 'nombre', 'correo', 'anulado', 'motivo_anulacion']
  const lines = [header.join(',')].concat(
    rows.map((r) =>
      [fmtDateTime(r.redeemed_at), r.period, r.venue_name, r.benefit_name, r.display_name, r.email, r.voided_at ? 'si' : 'no', r.void_reason].map(esc).join(','),
    ),
  )
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `dripo-canjes-${period}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

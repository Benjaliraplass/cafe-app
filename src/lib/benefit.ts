// Beneficios de Tostado Club: tipos y textos. La decisión la toma siempre el servidor
// (Edge Functions `benefit` y `venue`); aquí solo se traduce a palabras.

export type BenefitState = 'available' | 'redeemed' | 'not_today' | 'no_subscription' | 'inactive_subscription'

export interface BenefitRule {
  weekdays: number[] // ISO: 1 = lunes ... 7 = domingo. Vacío = todos.
  occurrences: number[] // 1..5 dentro del mes. Vacío = todas.
  starts_on: string | null // YYYY-MM-DD
  ends_on: string | null
}

export interface BenefitInfo extends BenefitRule {
  id: string
  slug: string
  name: string
  description: string
  items: string[]
  terms: string | null
}

/** Horario por día ISO: { "2": ["09:30", "16:30"] }. Día ausente = cerrado. */
export type VenueHours = Record<string, [string, string]>

export interface BenefitVenue {
  name: string
  address: string | null
  instagram: string | null
  maps_url: string | null
  photo_path: string | null
  hours: VenueHours | null
}

/** Un beneficio visible hoy, con el estado del usuario (`benefits_for_user` en la base). */
export interface MyBenefit extends BenefitInfo {
  state: BenefitState
  period: string // YYYY-MM en Santiago
  today: string // YYYY-MM-DD en Santiago
  next_date: string | null // not_today: próximo día. redeemed: cuándo vuelve, o null si no vuelve
  redeemed_at: string | null
  venues: BenefitVenue[]
}

export interface BenefitDetailData {
  benefit: MyBenefit | null
  email: string | null
  qr_url?: string
  expires_at?: number
}

/** Página de la suscripción en Tostado Club, con UTM para medir cuántos llegan desde Dripo. */
export function subscribeUrl(content: 'beneficios' | 'beneficio'): string {
  return `https://tostadoclub.com/products/suscripcion_cafe?utm_source=dripo&utm_medium=app&utm_campaign=cafe_gratis&utm_content=${content}`
}

export const isLocked = (b: Pick<MyBenefit, 'state'>) => b.state === 'no_subscription' || b.state === 'inactive_subscription'

/** Todavía no parte (anunciado con fecha de inicio futura). */
export const isUpcoming = (b: Pick<MyBenefit, 'starts_on' | 'today'>) => !!b.starts_on && b.today < b.starts_on

/** "Andariego Coffee Roasters" o "3 locales". */
export function venueLabel(venues: Pick<BenefitVenue, 'name'>[]): string {
  if (venues.length > 1) return `${venues.length} locales`
  return venues[0]?.name ?? 'Local por confirmar'
}

/** Estado en dos o tres palabras, para la etiqueta de la tarjeta. */
export function stateLabel(b: MyBenefit): string {
  if (isUpcoming(b)) return `Próximamente · ${dayLabel(b.starts_on!)}`
  switch (b.state) {
    case 'available':
      return 'Disponible'
    case 'redeemed':
      return 'Ya lo usaste'
    case 'not_today':
      return b.next_date ? `Vuelve el ${shortDay(b.next_date)}` : 'Hoy no aplica'
    default:
      return 'Solo suscriptores'
  }
}

/** Vigencia en una línea: "Hasta el 31 de enero", "Del 2 al 31 de enero", "Todos los meses". */
export function validityText(b: Pick<MyBenefit, 'starts_on' | 'ends_on' | 'today'>): string {
  const refYear = Number(b.today.slice(0, 4))
  if (isUpcoming(b)) {
    if (!b.ends_on) return `Desde el ${dayLabel(b.starts_on!, refYear)}`
    const s = parseDay(b.starts_on!)
    const e = parseDay(b.ends_on)
    const from = s.y === e.y && s.m === e.m ? String(s.d) : dayLabel(b.starts_on!, e.y)
    return `Del ${from} al ${dayLabel(b.ends_on, refYear)}`
  }
  if (!b.ends_on) return 'Una vez al mes'
  return b.ends_on === b.today ? 'Último día' : `Hasta el ${dayLabel(b.ends_on, refYear)}`
}

export interface BenefitGroups {
  now: MyBenefit[]
  upcoming: MyBenefit[]
  used: MyBenefit[]
}

/** Agrupa la lista para la página de beneficios. Los bloqueados van con los vigentes: la página explica el porqué. */
export function groupBenefits(all: MyBenefit[]): BenefitGroups {
  return {
    now: all.filter((b) => !isUpcoming(b) && b.state !== 'redeemed'),
    upcoming: all.filter(isUpcoming),
    used: all.filter((b) => !isUpcoming(b) && b.state === 'redeemed'),
  }
}

/** Una línea para la fila de Perfil. */
export function benefitsSummary(all: MyBenefit[]): string {
  if (all.some(isLocked)) return 'Exclusivos para suscriptores de Tostado Club'
  const n = all.filter((b) => b.state === 'available').length
  if (n > 0) return n === 1 ? '1 disponible' : `${n} disponibles`
  const up = all.filter(isUpcoming).length
  if (up > 0) return up === 1 ? '1 por comenzar' : `${up} por comenzar`
  return 'Ya usaste los de este mes'
}

// ---------------- Horario del local ----------------

const fmtTime = (t: string) => t.replace(/^0/, '')

/** Día ISO (1-7) y hora HH:MM en Santiago. */
export function santiagoClock(at = new Date()): { dow: number; time: string } {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at)
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? ''
  return { dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1, time: `${get('hour')}:${get('minute')}` }
}

/** "Abierto · cierra a las 18:00" / "Cerrado · abre mañana a las 9:30". Null sin horario cargado. */
export function openStatus(hours: VenueHours | null, at = new Date()): { open: boolean; text: string } | null {
  if (!hours || Object.keys(hours).length === 0) return null
  const { dow, time } = santiagoClock(at)
  const today = hours[dow]
  if (today && time >= today[0] && time < today[1]) return { open: true, text: `Abierto · cierra a las ${fmtTime(today[1])}` }
  if (today && time < today[0]) return { open: false, text: `Cerrado · abre hoy a las ${fmtTime(today[0])}` }
  for (let i = 1; i <= 7; i++) {
    const d = ((dow - 1 + i) % 7) + 1
    if (hours[d]) return { open: false, text: `Cerrado · abre ${i === 1 ? 'mañana' : `el ${WEEKDAYS[d - 1]}`} a las ${fmtTime(hours[d][0])}` }
  }
  return null
}

/** Horario agrupado por días seguidos con el mismo rango: [["Mié a vie", "9:30 a 18:00"], ...]. */
export function hoursRows(hours: VenueHours | null): { days: string; range: string; dows: number[] }[] {
  if (!hours) return []
  const rows: { dows: number[]; range: string }[] = []
  for (let d = 1; d <= 7; d++) {
    const range = hours[d] ? `${fmtTime(hours[d][0])} a ${fmtTime(hours[d][1])}` : 'Cerrado'
    const last = rows[rows.length - 1]
    if (last && last.range === range) last.dows.push(d)
    else rows.push({ dows: [d], range })
  }
  return rows.map((r) => {
    const a = WEEKDAY_SHORT[r.dows[0] - 1]
    const z = WEEKDAY_SHORT[r.dows[r.dows.length - 1] - 1]
    const days = r.dows.length === 1 ? WEEKDAYS[r.dows[0] - 1] : `${a} ${r.dows.length === 2 ? 'y' : 'a'} ${z.toLowerCase()}`
    return { ...r, days: days.charAt(0).toUpperCase() + days.slice(1) }
  })
}

/** Resultado que ve el barista al escanear o confirmar. */
export type BaristaResult =
  | 'ok'
  | 'redeemed'
  | 'not_today'
  | 'no_subscription'
  | 'inactive_subscription'
  | 'unavailable'
  | 'wrong_venue'
  | 'expired_code'
  | 'invalid_code'
  | 'check_expired'
  | 'invalid'
  | 'session_invalid'
  | 'verify_failed'

const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const WEEKDAYS_PLURAL = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos']
const ORDINALS = ['primer', 'segundo', 'tercer', 'cuarto', 'quinto']
export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const WEEKDAY_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)
const sorted = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b)

/** Fecha YYYY-MM-DD como día calendario (sin zona horaria). */
export function parseDay(s: string): { y: number; m: number; d: number } {
  const [y, m, d] = s.split('-').map(Number)
  return { y, m, d }
}

/** "16 de diciembre" o "16 de diciembre de 2027" si el año no es el de referencia. */
export function dayLabel(s: string, refYear?: number): string {
  const { y, m, d } = parseDay(s)
  return `${d} de ${MONTHS[m - 1]}${refYear && y !== refYear ? ` de ${y}` : ''}`
}

/** "sáb 2 de enero": corto, para etiquetas. */
export function shortDay(s: string): string {
  const { d, m } = parseDay(s)
  return `${WEEKDAY_SHORT[WEEKDAYS.indexOf(weekdayName(s))].toLowerCase()} ${d} de ${MONTHS[m - 1]}`
}

/** Día de la semana de una fecha YYYY-MM-DD ("miércoles"). */
export function weekdayName(s: string): string {
  const { y, m, d } = parseDay(s)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = domingo
  return WEEKDAYS[(dow + 6) % 7]
}

/**
 * La regla de días en palabras, para completar "Se puede usar ...".
 * Ej.: "todos los días", "solo los miércoles", "el primer fin de semana de cada mes",
 * "el primer y tercer lunes de cada mes", "los días 1 al 7 de cada mes".
 */
export function ruleText(rule: Pick<BenefitRule, 'weekdays' | 'occurrences'>): string {
  const wd = sorted(rule.weekdays)
  const oc = sorted(rule.occurrences)
  const weekend = wd.length === 2 && wd[0] === 6 && wd[1] === 7
  const weekdaysOnly = wd.length === 5 && wd.every((d, i) => d === i + 1)

  if (wd.length === 0 || wd.length === 7) {
    if (oc.length === 0 || oc.length === 5) return 'todos los días'
    const ranges = oc.map((o) => `${(o - 1) * 7 + 1} al ${o === 5 ? 31 : o * 7}`)
    return `los días ${list(ranges)} de cada mes`
  }
  if (oc.length === 0 || oc.length === 5) {
    if (weekend) return 'solo los fines de semana'
    if (weekdaysOnly) return 'de lunes a viernes'
    return `solo los ${list(wd.map((d) => WEEKDAYS_PLURAL[d - 1]))}`
  }
  const ords = list(oc.map((o) => ORDINALS[o - 1]))
  if (weekend) return `el ${ords} fin de semana de cada mes`
  return `el ${ords} ${list(wd.map((d) => WEEKDAYS[d - 1]))} de cada mes`
}

/** Mes siguiente a un período YYYY-MM, en palabras ("enero"). */
export function nextMonthName(period: string): string {
  const [, m] = period.split('-').map(Number)
  return MONTHS[m % 12]
}

/** Período YYYY-MM en palabras ("diciembre 2026"). */
export function periodLabel(period: string): string {
  const [y, m] = period.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}

/** Período actual en Santiago (YYYY-MM). */
export function santiagoPeriod(at = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit' }).formatToParts(at)
  const y = parts.find((p) => p.type === 'year')?.value
  const m = parts.find((p) => p.type === 'month')?.value
  return `${y}-${m}`
}

/** Motivo en una línea para la pantalla roja del barista. */
export function scanReason(r: BaristaResult): string {
  switch (r) {
    case 'redeemed':
      return 'Ya usó este beneficio este mes.'
    case 'not_today':
      return 'Hoy no aplica el beneficio.'
    case 'inactive_subscription':
      return 'Sin suscripción activa.'
    case 'no_subscription':
      return 'El correo no tiene suscripción.'
    case 'expired_code':
      return 'Código vencido. Pide que lo actualice.'
    case 'invalid_code':
      return 'Código no válido. Pide que lo vuelva a abrir en Dripo.'
    case 'wrong_venue':
      return 'Este local no participa del beneficio.'
    case 'unavailable':
      return 'El beneficio no está activo.'
    case 'check_expired':
      return 'Pasaron más de 3 minutos. Escanea de nuevo.'
    case 'verify_failed':
      return 'No pudimos verificar la suscripción. Intenta de nuevo.'
    case 'session_invalid':
      return 'La sesión del local se cerró. Ingresa la contraseña.'
    default:
      return 'Código no válido. Escanea de nuevo.'
  }
}

/** Presets del admin. */
export const RULE_PRESETS: { key: string; label: string; rule: Pick<BenefitRule, 'weekdays' | 'occurrences'> }[] = [
  { key: 'all', label: 'Todos los días', rule: { weekdays: [], occurrences: [] } },
  { key: 'weekday', label: 'Un día de la semana', rule: { weekdays: [3], occurrences: [] } },
  { key: 'first-weekend', label: 'Primer fin de semana del mes', rule: { weekdays: [6, 7], occurrences: [1] } },
]

/**
 * Espejo en el cliente de `benefit_rule_allows` (SQL). Solo para vistas previas: la validación real es del servidor.
 * Ocurrencia = (día - 1) / 7 + 1, igual que en la base.
 */
export function ruleAllows(day: string, rule: BenefitRule): boolean {
  const { y, m, d } = parseDay(day)
  if (rule.starts_on && day < rule.starts_on) return false
  if (rule.ends_on && day > rule.ends_on) return false
  const isoDow = ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7) + 1
  if (rule.weekdays.length && !rule.weekdays.includes(isoDow)) return false
  if (rule.occurrences.length && !rule.occurrences.includes(Math.floor((d - 1) / 7) + 1)) return false
  return true
}

/** Primer día válido después de `day` (hasta 400 días), o null. */
export function nextAllowed(day: string, rule: BenefitRule): string | null {
  const { y, m, d } = parseDay(day)
  for (let i = 1; i <= 400; i++) {
    const s = new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10)
    if (ruleAllows(s, rule)) return s
  }
  return null
}

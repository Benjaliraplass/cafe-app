// Beneficio "Café gratis" (Tostado Club): tipos y textos. La decisión la toma siempre el servidor
// (Edge Functions `benefit` y `venue`); aquí solo se traduce a palabras.

export type BenefitState = 'available' | 'redeemed' | 'not_today' | 'unavailable' | 'no_subscription' | 'inactive_subscription'

export interface BenefitRule {
  weekdays: number[] // ISO: 1 = lunes ... 7 = domingo. Vacío = todos.
  occurrences: number[] // 1..5 dentro del mes. Vacío = todas.
  starts_on: string | null // YYYY-MM-DD
  ends_on: string | null
}

export interface BenefitInfo extends BenefitRule {
  id: string
  name: string
  description: string
}

export interface BenefitVenue {
  name: string
  address: string | null
}

export interface BenefitStatus {
  state: BenefitState
  period?: string
  today?: string
  next_date?: string | null
  redeemed_at?: string | null
  email?: string | null
  benefit: BenefitInfo | null
  venues: BenefitVenue[]
  qr_url?: string
  expires_at?: number
}

/**
 * Pista barata para Inicio y Perfil (`my_benefit_hint()`): solo la tabla local, sin Ventipay en vivo.
 * `state` es null con la versión anterior de la función (antes de la migración 20261221120000).
 */
export interface BenefitHint {
  benefit_active: boolean
  subscriber: boolean
  state: BenefitState | null
  next_date: string | null
  period: string | null
  venue: string | null
  venues: number
}

/** Página de la suscripción en Tostado Club, con UTM para medir cuántos llegan desde Dripo. */
export function subscribeUrl(content: 'mi_cafe' | 'inicio'): string {
  return `https://tostadoclub.com/products/suscripcion_cafe?utm_source=dripo&utm_medium=app&utm_campaign=cafe_gratis&utm_content=${content}`
}

/** "Below MUT" o "3 locales". */
export function venueLabel(h: Pick<BenefitHint, 'venue' | 'venues'>): string {
  if (h.venues > 1) return `${h.venues} locales`
  return h.venue ?? 'los locales asociados'
}

export interface BenefitCardText {
  title: string
  subtitle: string
  locked: boolean
}

/**
 * Texto de la tarjeta de Inicio y de la fila de Perfil según el estado. null = no mostrar nada.
 * Sin suscripción en la tabla local se muestra "Beneficio bloqueado": Mi café revisa en vivo al entrar.
 */
export function benefitCardText(h: BenefitHint | null): BenefitCardText | null {
  if (!h?.benefit_active) return null
  const where = venueLabel(h)
  const state = h.state ?? (h.subscriber ? 'available' : 'no_subscription')
  switch (state) {
    case 'available':
      return { title: 'Canjea aquí tu café gratis', subtitle: `Muestra tu código en ${where}`, locked: false }
    case 'redeemed':
      return h.period
        ? { title: `Ya usaste tu café de ${MONTHS[parseDay(`${h.period}-01`).m - 1]}`, subtitle: `Vuelve el 1 de ${nextMonthName(h.period)}`, locked: false }
        : { title: 'Ya usaste tu café de este mes', subtitle: 'Vuelve el próximo mes', locked: false }
    case 'not_today':
      return {
        title: h.next_date ? `Tu café gratis: ${weekdayName(h.next_date)} ${parseDay(h.next_date).d}` : 'Hoy no aplica tu café gratis',
        subtitle: `En ${where}`,
        locked: false,
      }
    case 'inactive_subscription':
      return { title: 'Beneficio bloqueado', subtitle: 'Tu suscripción a Tostado Club tiene un pago pendiente', locked: true }
    case 'no_subscription':
      return { title: 'Beneficio bloqueado', subtitle: 'Suscríbete a Tostado Club y desbloquea un café gratis al mes', locked: true }
    default:
      return null
  }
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

/** Día de la semana de una fecha YYYY-MM-DD ("miércoles"). */
export function weekdayName(s: string): string {
  const { y, m, d } = parseDay(s)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0 = domingo
  return WEEKDAYS[(dow + 6) % 7]
}

/**
 * La regla de días en palabras, para completar "Tu café está disponible ...".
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
      return 'Ya canjeó su café este mes.'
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

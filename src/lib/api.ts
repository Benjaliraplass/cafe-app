import { supabase, PHOTOS_BUCKET, AVATARS_BUCKET } from './supabase'
import type {
  RecipeFeedback,
  Cafe,
  Coffee,
  CoffeeLog,
  Currency,
  CoffeePublicStats,
  DailyMetric,
  Equipment,
  FunnelStep,
  RetentionCell,
  TopItem,
  UserFacts,
  FeaturedRecipe,
  MethodFamily,
  OriginNote,
  PublicLog,
  Recipe,
  RecipeData,
  ScanResult,
  UserRole,
} from './types'
import { normalizeTaste, type TasteProfile } from './taste'
import type { BaristaResult, BenefitDetailData, BenefitInfo, BenefitVenue, MyBenefit } from './benefit'

// ---------- Utilidades ----------

export function slugify(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

async function invoke<T>(fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body })
  if (error) {
    // supabase-js envuelve errores HTTP; intentamos rescatar el mensaje del body. Si no hay (sin red,
    // 401/503/546 del gateway), un mensaje en español en vez del texto en inglés de supabase-js.
    console.warn(`invoke ${fn}`, error.message)
    let msg = 'No pudimos conectar. Revisa tu conexión e intenta de nuevo.'
    try {
      const ctx = (error as { context?: Response }).context
      if (ctx && typeof ctx.json === 'function') {
        const j = await ctx.json()
        if (j?.error) msg = j.error
      }
    } catch {
      // ignorar
    }
    throw new Error(msg)
  }
  if (!data?.ok) throw new Error(data?.error ?? 'Error desconocido')
  return data.data as T
}

// ---------- IA ----------

/** Lee una o varias fotos de la misma bolsa (hasta 3: frente, dorso, etiqueta extra). */
export function scanLabel(images: { base64: string; mediaType?: string }[]) {
  return invoke<ScanResult>('scan-label', {
    images: images.slice(0, 3).map((im) => ({ image_base64: im.base64, media_type: im.mediaType ?? 'image/jpeg' })),
  })
}

export interface SuggestRecipeInput {
  coffee?: (Partial<Coffee> & { roaster_name?: string | null; roast_date?: string | null }) | null
  coffee_description?: string
  method_family?: MethodFamily
  dripper: string
  servings?: number
  dose_g?: number
  equipment?: string
  preferences?: string
  /** Resultado de la última preparación y el ajuste a aplicar (ver lib/brewFeedback.ts). */
  previous_feedback?: string
}

export function suggestRecipe(input: SuggestRecipeInput) {
  return invoke<RecipeData>('suggest-recipe', input as unknown as Record<string, unknown>)
}

/** Convierte un CoffeeLog en el bloque `coffee` que espera la función de recetas. */
export function coffeeFromLog(log: CoffeeLog): SuggestRecipeInput['coffee'] {
  const c = log.coffee
  return {
    name: c?.name,
    roaster_name: c?.roaster?.name ?? null,
    origin_country: c?.origin_country,
    region: c?.region,
    farm: c?.farm,
    variety: c?.variety,
    process: c?.process,
    altitude_masl: c?.altitude_masl,
    sca_score: c?.sca_score,
    roast_level: c?.roast_level,
    roast_profile: c?.roast_profile,
    tasting_notes: c?.tasting_notes,
    roast_date: log.roast_date,
  }
}

// ---------- Guardar un café escaneado ----------

export interface SaveLogInput {
  userId: string
  photoBlob: Blob | null
  scan: ScanResult | null
  coffee: {
    roaster_name: string
    roaster_country: string | null
    name: string
    origin_country: string | null
    region: string | null
    farm: string | null
    producer: string | null
    variety: string | null
    process: string | null
    altitude_masl: number | null
    sca_score: number | null
    roast_level: string | null
    roast_profile: Coffee['roast_profile']
    tasting_notes: string[]
  }
  log: {
    rating: number | null
    notes: string | null
    brew_method: string | null
    roast_date: string | null
    bought_at: string | null
    price_clp: number | null
    currency: Currency
  }
}

export async function saveLog(input: SaveLogInput): Promise<string> {
  const { userId, photoBlob, scan, coffee, log } = input

  // 1. Foto
  let photo_path: string | null = null
  if (photoBlob) {
    photo_path = `${userId}/${crypto.randomUUID()}.jpg`
    const { error } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .upload(photo_path, photoBlob, { contentType: 'image/jpeg', upsert: false })
    if (error) throw new Error(`No se pudo subir la foto: ${error.message}`)
  }

  // 2. Tostador (buscar por slug, crear si no existe)
  let roaster_id: string | null = null
  const roasterName = coffee.roaster_name.trim()
  if (roasterName) {
    const slug = slugify(roasterName)
    const { data: existing } = await supabase.from('roasters').select('id, country').eq('slug', slug).maybeSingle()
    if (existing) {
      roaster_id = existing.id
      // Solo el creador puede actualizar (RLS); si no es mío, la actualización no afecta filas y seguimos
      if (coffee.roaster_country && coffee.roaster_country !== existing.country) {
        await supabase.from('roasters').update({ country: coffee.roaster_country }).eq('id', existing.id)
      }
    } else {
      const { data: created, error } = await supabase
        .from('roasters')
        .insert({ name: roasterName, slug, country: coffee.roaster_country ?? 'Chile', created_by: userId })
        .select('id')
        .single()
      if (error) throw new Error(`No se pudo crear el tostador: ${error.message}`)
      roaster_id = created.id
    }
  }

  // 3. Café (buscar por tostador + nombre, crear si no existe)
  let coffee_id: string | null = null
  const coffeeName = coffee.name.trim() || 'Café sin nombre'
  {
    let q = supabase.from('coffees').select('id').ilike('name', coffeeName)
    q = roaster_id ? q.eq('roaster_id', roaster_id) : q.is('roaster_id', null)
    const { data: existing } = await q.limit(1).maybeSingle()
    if (existing) {
      coffee_id = existing.id
    } else {
      const { data: created, error } = await supabase
        .from('coffees')
        .insert({
          roaster_id,
          name: coffeeName,
          origin_country: coffee.origin_country,
          region: coffee.region,
          farm: coffee.farm,
          producer: coffee.producer,
          variety: coffee.variety,
          process: coffee.process,
          altitude_masl: coffee.altitude_masl,
          sca_score: coffee.sca_score,
          roast_level: coffee.roast_level,
          roast_profile: coffee.roast_profile,
          tasting_notes: coffee.tasting_notes,
          created_by: userId,
        })
        .select('id')
        .single()
      if (error) throw new Error(`No se pudo crear el café: ${error.message}`)
      coffee_id = created.id
    }
  }

  // 4. Registro del diario
  const { data: created, error } = await supabase
    .from('coffee_logs')
    .insert({
      user_id: userId,
      coffee_id,
      photo_path,
      rating: log.rating,
      notes: log.notes,
      brew_method: log.brew_method,
      roast_date: log.roast_date,
      bought_at: log.bought_at,
      price_clp: log.price_clp,
      currency: log.currency,
      raw_scan: scan,
    })
    .select('id')
    .single()
  if (error) throw new Error(`No se pudo guardar el registro: ${error.message}`)
  return created.id
}

// ---------- Lecturas ----------

const LOG_SELECT = `
  id, user_id, coffee_id, photo_path, rating, notes, brew_method, roast_date, bought_at, price_clp, currency,
  is_public, is_favorite, consumed_at, created_at,
  coffee:coffees (
    id, roaster_id, name, origin_country, region, farm, producer, variety, process, altitude_masl, sca_score,
    roast_level, roast_profile, tasting_notes, photo_path, is_published,
    roaster:roasters ( id, name, slug, country, city, website, instagram )
  )
`

const COFFEE_SELECT = `
  id, roaster_id, name, origin_country, region, farm, producer, variety, process, altitude_masl, sca_score,
  roast_level, roast_profile, tasting_notes, photo_path, is_published, published_at,
  roaster:roasters ( id, name, slug, country, city, website, instagram )
`

export async function listMyLogs(userId: string): Promise<CoffeeLog[]> {
  const { data, error } = await supabase
    .from('coffee_logs')
    .select(LOG_SELECT)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as CoffeeLog[]
}

export async function getLog(id: string): Promise<CoffeeLog | null> {
  const { data, error } = await supabase.from('coffee_logs').select(LOG_SELECT).eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as unknown as CoffeeLog) ?? null
}

export interface UpdateLogInput {
  userId: string
  log: CoffeeLog
  photoBlob: Blob | null
  coffee: SaveLogInput['coffee']
  logFields: SaveLogInput['log']
}

/**
 * Actualiza un registro. El café del catálogo se actualiza si lo creé yo; si pertenece a otro usuario
 * (RLS no permite editarlo), se crea una copia propia y se re-enlaza el registro.
 */
export async function updateLog(input: UpdateLogInput): Promise<void> {
  const { userId, log, photoBlob, coffee, logFields } = input

  // 1. Foto nueva (opcional)
  let photo_path = log.photo_path
  if (photoBlob) {
    const path = `${userId}/${crypto.randomUUID()}.jpg`
    const { error } = await supabase.storage.from(PHOTOS_BUCKET).upload(path, photoBlob, { contentType: 'image/jpeg' })
    if (error) throw new Error(`No se pudo subir la foto: ${error.message}`)
    photo_path = path
  }

  // 2. Tostador
  let roaster_id: string | null = log.coffee?.roaster_id ?? null
  const roasterName = coffee.roaster_name.trim()
  if (roasterName) {
    const slug = slugify(roasterName)
    const { data: existing } = await supabase.from('roasters').select('id, country').eq('slug', slug).maybeSingle()
    if (existing) {
      roaster_id = existing.id
      if (coffee.roaster_country && coffee.roaster_country !== existing.country) {
        await supabase.from('roasters').update({ country: coffee.roaster_country }).eq('id', existing.id)
      }
    } else {
      const { data: created, error } = await supabase
        .from('roasters')
        .insert({ name: roasterName, slug, country: coffee.roaster_country ?? 'Chile', created_by: userId })
        .select('id')
        .single()
      if (error) throw new Error(`No se pudo crear el tostador: ${error.message}`)
      roaster_id = created.id
    }
  } else {
    roaster_id = null
  }

  // 3. Café: intentar actualizar el existente; si RLS no lo permite (0 filas), crear uno propio
  const coffeeFields = {
    roaster_id,
    name: coffee.name.trim() || 'Café sin nombre',
    origin_country: coffee.origin_country,
    region: coffee.region,
    farm: coffee.farm,
    producer: coffee.producer,
    variety: coffee.variety,
    process: coffee.process,
    altitude_masl: coffee.altitude_masl,
    sca_score: coffee.sca_score,
    roast_level: coffee.roast_level,
    roast_profile: coffee.roast_profile,
    tasting_notes: coffee.tasting_notes,
  }
  let coffee_id = log.coffee_id
  let updated = false
  if (coffee_id) {
    const { data, error } = await supabase.from('coffees').update(coffeeFields).eq('id', coffee_id).select('id')
    if (error) throw new Error(`No se pudo actualizar el café: ${error.message}`)
    updated = (data?.length ?? 0) > 0
  }
  if (!updated) {
    const { data: created, error } = await supabase
      .from('coffees')
      .insert({ ...coffeeFields, created_by: userId })
      .select('id')
      .single()
    if (error) throw new Error(`No se pudo crear el café: ${error.message}`)
    coffee_id = created.id
  }

  // 4. Registro
  const { error } = await supabase
    .from('coffee_logs')
    .update({ coffee_id, photo_path, ...logFields })
    .eq('id', log.id)
  if (error) throw new Error(`No se pudo guardar el registro: ${error.message}`)
}

export async function setFavorite(id: string, value: boolean): Promise<void> {
  const { error } = await supabase.from('coffee_logs').update({ is_favorite: value }).eq('id', id)
  if (error) throw new Error(error.message)
}

export async function deleteLog(id: string): Promise<void> {
  const { error } = await supabase.from('coffee_logs').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export async function listRecipesForLog(logId: string): Promise<Recipe[]> {
  const { data, error } = await supabase
    .from('recipes')
    .select('id, coffee_log_id, brew_method, title, params, steps, rationale, created_at, feedback:recipe_feedback ( id, recipe_id, signal, note, rule_id, suggestion, created_at )')
    .eq('coffee_log_id', logId)
    .order('created_at', { ascending: false })
    .order('created_at', { referencedTable: 'recipe_feedback', ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as Recipe[]
}

export async function saveRecipeFeedback(input: {
  userId: string
  recipeId: string
  signal: RecipeFeedback['signal']
  note: string | null
  ruleId: string | null
  suggestion: string
}): Promise<RecipeFeedback> {
  const { data, error } = await supabase
    .from('recipe_feedback')
    .insert({ user_id: input.userId, recipe_id: input.recipeId, signal: input.signal, note: input.note, rule_id: input.ruleId, suggestion: input.suggestion })
    .select('id, recipe_id, signal, note, rule_id, suggestion, created_at')
    .single()
  if (error) throw new Error(error.message)
  return data as RecipeFeedback
}

export async function saveRecipe(input: {
  userId: string
  coffeeId: string | null
  logId: string | null
  recipe: RecipeData
}): Promise<void> {
  const { error } = await supabase.from('recipes').insert({
    user_id: input.userId,
    coffee_id: input.coffeeId,
    coffee_log_id: input.logId,
    brew_method: input.recipe.brew_method,
    title: input.recipe.title,
    params: input.recipe.params,
    steps: input.recipe.steps,
    rationale: [
      input.recipe.rationale,
      input.recipe.rest_advice ? `Reposo: ${input.recipe.rest_advice}` : null,
      input.recipe.adjustments.length
        ? 'Ajustes: ' + input.recipe.adjustments.map((a) => `si ${a.if}, ${a.then}`).join('; ')
        : null,
    ]
      .filter(Boolean)
      .join('\n\n'),
    source: 'ai',
  })
  if (error) throw new Error(error.message)
}

export async function listCafes(): Promise<Cafe[]> {
  const { data, error } = await supabase
    .from('cafes')
    .select('id, name, slug, kind, address, comuna, city, region, instagram, website, description, lat, lng, status, google_maps_url, photo_path, created_by, created_at')
    .eq('status', 'approved')
    .order('city')
    .order('name')
  if (error) throw new Error(error.message)
  return (data ?? []) as Cafe[]
}

export interface SavedRecipe extends Recipe {
  coffee: { id: string; name: string; roaster: { name: string } | null } | null
}

export async function listMyRecipes(userId: string): Promise<SavedRecipe[]> {
  const { data, error } = await supabase
    .from('recipes')
    .select('id, coffee_log_id, brew_method, title, params, steps, rationale, created_at, coffee:coffees ( id, name, roaster:roasters ( name ) ), feedback:recipe_feedback ( id, recipe_id, signal, note, rule_id, suggestion, created_at )')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .order('created_at', { referencedTable: 'recipe_feedback', ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as SavedRecipe[]
}

// ---------- Perfil ----------

export interface Profile {
  id: string
  display_name: string | null
  avatar_url: string | null
  country: string | null
  role: UserRole
  equipment: Equipment
  /** Null = el walkthrough de bienvenida todavía no se mostró. */
  onboarded_at: string | null
  /** Código de invitación: es el ?ref= de los enlaces compartidos y de /unete. */
  invite_code: string
  /** Quién lo invitó (null si entró como cliente de Tostado Club o es fundador). */
  invited_by: string | null
  is_founder: boolean
}

const PROFILE_SELECT = 'id, display_name, avatar_url, country, role, equipment, onboarded_at, invite_code, invited_by, is_founder'

export async function getProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select(PROFILE_SELECT).eq('id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  return {
    id: data.id,
    display_name: data.display_name,
    avatar_url: data.avatar_url,
    country: data.country,
    role: (data.role ?? 'user') as UserRole,
    equipment: (data.equipment ?? {}) as Equipment,
    onboarded_at: data.onboarded_at ?? null,
    invite_code: data.invite_code ?? '',
    invited_by: data.invited_by ?? null,
    is_founder: Boolean(data.is_founder),
  }
}

// ---------- Invitaciones (Lote 10) ----------

export interface MyInvites {
  code: string
  total: number
  used: number
  seen: number
}

/** Mi cupo: total desbloqueado, usadas (amigos que crearon cuenta) y cuántas ya vi en la hoja de desbloqueo. */
export async function getMyInvites(): Promise<MyInvites> {
  const { data, error } = await supabase.rpc('my_invites')
  if (error) throw new Error(error.message)
  const row = (Array.isArray(data) ? data[0] : data) as Partial<MyInvites> | undefined
  return { code: row?.code ?? '', total: row?.total ?? 0, used: row?.used ?? 0, seen: row?.seen ?? 0 }
}

export async function markInvitesSeen(): Promise<void> {
  const { error } = await supabase.rpc('mark_invites_seen')
  if (error) throw new Error(error.message)
}

/** Dueño de un código (nombre de pila) y si le queda cupo. Público; null si el código no existe. */
export async function getInviteInfo(code: string): Promise<{ first_name: string; has_quota: boolean } | null> {
  const { data, error } = await supabase.rpc('invite_info', { p_code: code })
  if (error) return null
  const row = (Array.isArray(data) ? data[0] : data) as { first_name: string; has_quota: boolean } | undefined
  return row ?? null
}

export type JoinStatus = 'invited' | 'waitlist' | 'exists'

/** Pide entrar a la beta: lista blanca, código con cupo o lista de espera. Sin sesión. */
export function joinBeta(email: string, ref: string | null): Promise<{ status: JoinStatus }> {
  return invoke<{ status: JoinStatus }>('join', { email, ref })
}

/** Enlace personal de invitación. */
export function inviteUrl(code: string): string {
  return `${window.location.origin}/unete?ref=${code}`
}

/** Marca el walkthrough como visto (una vez por cuenta). */
export async function markOnboarded(userId: string): Promise<void> {
  const { error } = await supabase.from('profiles').update({ onboarded_at: new Date().toISOString() }).eq('id', userId)
  if (error) throw new Error(error.message)
}

export async function updateEquipment(userId: string, equipment: Equipment): Promise<void> {
  const clean: Equipment = {
    grinder: equipment.grinder?.trim() || undefined,
    espresso_machine: equipment.espresso_machine?.trim() || undefined,
    other: equipment.other?.trim() || undefined,
    drippers: equipment.drippers?.length ? equipment.drippers : undefined,
  }
  const { error } = await supabase.from('profiles').update({ equipment: clean }).eq('id', userId)
  if (error) throw new Error(error.message)
}

export async function updateProfile(
  userId: string,
  fields: { display_name?: string | null; country?: string | null },
): Promise<void> {
  const patch: Record<string, string | null> = {}
  if ('display_name' in fields) patch.display_name = fields.display_name?.trim() || null
  if ('country' in fields) patch.country = fields.country?.trim() || null
  const { error } = await supabase.from('profiles').update(patch).eq('id', userId)
  if (error) throw new Error(error.message)
}

/**
 * Sube la foto de perfil al bucket `avatars` en la carpeta del usuario y guarda la
 * ruta en `profiles.avatar_url`. Se agrega un sufijo de versión para evitar la caché del CDN.
 */
export async function uploadAvatar(userId: string, blob: Blob): Promise<string> {
  const path = `${userId}/avatar-${Date.now()}.jpg`
  const { error: upErr } = await supabase.storage
    .from(AVATARS_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: true })
  if (upErr) throw new Error(upErr.message)

  const { error } = await supabase.from('profiles').update({ avatar_url: path }).eq('id', userId)
  if (error) throw new Error(error.message)

  // Limpieza best-effort de avatares anteriores del mismo usuario.
  const { data: files } = await supabase.storage.from(AVATARS_BUCKET).list(userId)
  const old = (files ?? []).map((f) => `${userId}/${f.name}`).filter((p) => p !== path)
  if (old.length) await supabase.storage.from(AVATARS_BUCKET).remove(old)

  return path
}

// ---------- Catálogo público de cafés ----------

/** Cafés publicados en el catálogo, más recientes primero. */
export async function listPublishedCoffees(limit = 20): Promise<Coffee[]> {
  const { data, error } = await supabase
    .from('coffees')
    .select(COFFEE_SELECT)
    .eq('is_published', true)
    .order('published_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as Coffee[]
}

/** Café recién escaneado, para la marquesina de la landing (sin sesión). Solo datos del catálogo, nunca quién lo escaneó. */
export type RecentCoffee = { id: string; name: string; roaster: string; origin: string }

/**
 * Últimos cafés que entraron al catálogo (cada uno nació de un escaneo), filtrados para que se vean bien en la landing:
 * con tostador y país de origen, sin los que se llaman igual que su tostador y sin repetidos.
 */
export async function listRecentlyScannedCoffees(limit = 16): Promise<RecentCoffee[]> {
  const { data, error } = await supabase
    .from('coffees')
    .select('id, name, origin_country, roaster:roasters ( name )')
    .not('origin_country', 'is', null)
    .not('roaster_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(limit * 3)
  if (error) throw new Error(error.message)
  const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '')
  const seen = new Set<string>()
  const out: RecentCoffee[] = []
  for (const row of (data ?? []) as unknown as Array<{ id: string; name: string; origin_country: string; roaster: { name: string } | null }>) {
    const name = row.name?.trim()
    const roaster = row.roaster?.name?.trim()
    if (!name || !roaster) continue
    const n = norm(name)
    const r = norm(roaster)
    // "Quinientos Cuatro Coffee Roasters" como nombre del café: la IA no encontró el nombre real.
    if (!n || n === r || r.startsWith(n) || n.startsWith(r)) continue
    // "Muro coffee roaster": otro nombre de tostador leído como nombre del café.
    if (/roaster|tostador/i.test(name)) continue
    const key = `${n}|${r}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ id: row.id, name, roaster, origin: row.origin_country.trim() })
    if (out.length >= limit) break
  }
  return out
}

/** Ficha pública: café + estadísticas + registros compartidos. Funciona sin sesión. */
export async function getPublicCoffee(id: string): Promise<{ coffee: Coffee; stats: CoffeePublicStats | null; logs: PublicLog[] } | null> {
  const { data: coffee, error } = await supabase.from('coffees').select(COFFEE_SELECT).eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  if (!coffee) return null
  const [{ data: stats }, { data: logs, error: logsErr }] = await Promise.all([
    supabase.from('coffee_public_stats').select('coffee_id, avg_rating, ratings_count').eq('coffee_id', id).maybeSingle(),
    supabase
      .from('coffee_logs')
      .select('id, rating, notes, brew_method, consumed_at, profile:profiles ( display_name, avatar_url )')
      .eq('coffee_id', id)
      .eq('is_public', true)
      .order('created_at', { ascending: false })
      .limit(20),
  ])
  if (logsErr) throw new Error(logsErr.message)
  return {
    coffee: coffee as unknown as Coffee,
    stats: (stats as CoffeePublicStats | null) ?? null,
    logs: (logs ?? []) as unknown as PublicLog[],
  }
}

// ---------- Sobre su origen ----------

/** Textos de país, región y finca de un café (una fila por clave esperada). Funciona sin sesión. */
export async function getOriginNotes(coffeeId: string): Promise<OriginNote[]> {
  const { data, error } = await supabase.rpc('get_origin_notes', { p_coffee_id: coffeeId })
  if (error) throw new Error(error.message)
  return (data ?? []) as OriginNote[]
}

/** Genera lo que falte: 'place' = país y región (rápido), 'farm' = finca con búsqueda web (lento). */
export async function generateOriginNotes(coffeeId: string, part: 'place' | 'farm'): Promise<void> {
  await invoke<{ created: string[] }>('origin-story', { coffee_id: coffeeId, part })
}

/** Admin: oculta (o vuelve a mostrar) un texto de origen. */
export async function setOriginNoteHidden(id: string, hidden: boolean): Promise<void> {
  const { error } = await supabase.from('origin_notes').update({ hidden, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) throw new Error(error.message)
}

/** El usuario comparte (o deja de compartir) su registro en la ficha pública del café. */
export async function setLogPublic(id: string, value: boolean): Promise<void> {
  const { error } = await supabase.from('coffee_logs').update({ is_public: value }).eq('id', id)
  if (error) throw new Error(error.message)
}

/** Solo admin: publica un café en el catálogo (opcionalmente con la foto de un registro). */
export async function setCoffeePublished(coffeeId: string, value: boolean, photoPath?: string | null): Promise<void> {
  const patch: Record<string, unknown> = { is_published: value, published_at: value ? new Date().toISOString() : null }
  if (photoPath !== undefined) patch.photo_path = photoPath
  const { error } = await supabase.from('coffees').update(patch).eq('id', coffeeId)
  if (error) throw new Error(error.message)
}

// ---------- Recetas destacadas ----------

const FEATURED_SELECT =
  'id, slug, title, author, author_role, country, event, method_family, dripper, params, steps, story, source_url, photo_path, is_published, sort_order, created_at'

export async function listFeaturedRecipes(opts: { includeDrafts?: boolean } = {}): Promise<FeaturedRecipe[]> {
  let q = supabase.from('featured_recipes').select(FEATURED_SELECT).order('sort_order').order('created_at', { ascending: false })
  if (!opts.includeDrafts) q = q.eq('is_published', true)
  const { data, error } = await q
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as FeaturedRecipe[]
}

export async function getFeaturedRecipe(slug: string): Promise<FeaturedRecipe | null> {
  const { data, error } = await supabase.from('featured_recipes').select(FEATURED_SELECT).eq('slug', slug).maybeSingle()
  if (error) throw new Error(error.message)
  return (data as unknown as FeaturedRecipe) ?? null
}

export type FeaturedRecipeInput = Omit<FeaturedRecipe, 'id' | 'created_at'> & { id?: string }

/** Solo admin: crea o actualiza una receta destacada. */
export async function upsertFeaturedRecipe(userId: string, input: FeaturedRecipeInput): Promise<string> {
  const row = { ...input, created_by: userId }
  const { data, error } = await supabase.from('featured_recipes').upsert(row).select('id').single()
  if (error) throw new Error(error.message)
  return data.id as string
}

export async function deleteFeaturedRecipe(id: string): Promise<void> {
  const { error } = await supabase.from('featured_recipes').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// ---------- Cafeterías: alta y moderación ----------

const CAFE_SELECT =
  'id, name, slug, kind, address, comuna, city, region, instagram, website, description, lat, lng, status, google_maps_url, photo_path, created_by, rejection_reason, created_at'

export interface NewCafeInput {
  name: string
  kind: Cafe['kind']
  address: string | null
  comuna: string | null
  city: string | null
  region: string | null
  lat: number | null
  lng: number | null
  instagram: string | null
  website: string | null
  description: string | null
  google_maps_url: string | null
  photo_path: string | null
}

/** Un usuario propone una cafetería; queda pendiente de aprobación. */
export async function submitCafe(userId: string, input: NewCafeInput): Promise<string> {
  const base = slugify(input.name) || 'cafeteria'
  const slug = `${base}-${Math.random().toString(36).slice(2, 7)}`
  const { data, error } = await supabase
    .from('cafes')
    .insert({ ...input, slug, status: 'pending', created_by: userId })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  return data.id as string
}

/** Cafeterías del usuario (incluye pendientes y rechazadas, por RLS solo las propias). */
export async function listMyCafes(userId: string): Promise<Cafe[]> {
  const { data, error } = await supabase.from('cafes').select(CAFE_SELECT).eq('created_by', userId).order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as Cafe[]
}

/** Solo admin: cola de moderación. */
export async function listPendingCafes(): Promise<Cafe[]> {
  const { data, error } = await supabase.from('cafes').select(CAFE_SELECT).eq('status', 'pending').order('created_at')
  if (error) throw new Error(error.message)
  return (data ?? []) as Cafe[]
}

/** Solo admin: aprueba o rechaza una cafetería. */
export async function moderateCafe(adminId: string, cafeId: string, decision: 'approved' | 'rejected', reason?: string): Promise<void> {
  const { error } = await supabase
    .from('cafes')
    .update({
      status: decision,
      approved_by: adminId,
      approved_at: new Date().toISOString(),
      rejection_reason: decision === 'rejected' ? reason ?? null : null,
    })
    .eq('id', cafeId)
  if (error) throw new Error(error.message)
}

// ---------- Perfil de gusto (privado) ----------

export async function getTasteProfile(userId: string): Promise<TasteProfile | null> {
  const { data, error } = await supabase.from('taste_profiles').select('data').eq('user_id', userId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  return normalizeTaste(data.data)
}

export async function upsertTasteProfile(userId: string, taste: TasteProfile): Promise<void> {
  const { error } = await supabase.from('taste_profiles').upsert({ user_id: userId, data: taste }, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
}

// ---------------- Analítica (solo admin; las funciones exigen is_admin()) ----------------

async function adminRpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T[]> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return (data ?? []) as T[]
}

export const adminUserFacts = () => adminRpc<UserFacts>('admin_user_facts')
export const adminDailyMetrics = (days: number) => adminRpc<DailyMetric>('admin_daily_metrics', { p_days: days })
export const adminFunnel = (days: number) => adminRpc<FunnelStep>('admin_funnel', { p_days: days })
export const adminRetention = (weeks = 12) => adminRpc<RetentionCell>('admin_retention', { p_weeks: weeks })
export const adminTop = (days: number, limit = 8) => adminRpc<TopItem>('admin_top', { p_days: days, p_limit: limit })
export interface InviteStats {
  founders: number
  invited: number
  unlocked: number
  used: number
  allowlist: number
  waitlist: number
}
export const adminInviteStats = () => adminRpc<InviteStats>('admin_invite_stats')

// ---------------- Beneficios (Tostado Club) ----------------
// La decisión la toman las Edge Functions `benefit` y `venue`; el cliente solo muestra.

/** Beneficios visibles hoy con el estado del usuario. Revisa la suscripción en vivo si no figura activa. */
export const listBenefits = () => invoke<{ benefits: MyBenefit[]; email: string | null }>('benefit', { action: 'list' })

/** Un beneficio. Con `qr` y si está disponible, trae el código firmado (vence en ~75 s). */
export const getBenefit = (slug: string, qr = false) => invoke<BenefitDetailData>('benefit', { action: 'get', slug, qr })

/** Igual que listBenefits pero barata (solo la tabla local, sin Ventipay): Inicio, Perfil y seguimiento del canje. */
export async function myBenefits(): Promise<MyBenefit[]> {
  const { data, error } = await supabase.rpc('my_benefits')
  if (error) throw new Error(error.message)
  return (data ?? []) as MyBenefit[]
}

/** Error de la pantalla del barista; `session` = hay que volver a pedir la contraseña. */
export class VenueError extends Error {
  code: 'session' | 'other'
  constructor(message: string, code: 'session' | 'other' = 'other') {
    super(message)
    this.code = code
  }
}

async function venueCall<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('venue', { body })
  if (error) {
    let msg = 'No pudimos conectar. Revisa la conexión e intenta de nuevo.'
    let code: 'session' | 'other' = 'other'
    try {
      const ctx = (error as { context?: Response }).context
      if (ctx && typeof ctx.json === 'function') {
        const j = await ctx.json()
        if (j?.error) msg = j.error
        if (j?.code === 'session') code = 'session'
      }
    } catch {
      // ignorar
    }
    throw new VenueError(msg, code)
  }
  if (!data?.ok) throw new VenueError(data?.error ?? 'Error desconocido', data?.code === 'session' ? 'session' : 'other')
  return data.data as T
}

export interface VenueInfo {
  name: string
  address: string | null
}

export const venueLogin = (password: string) =>
  venueCall<{ session: string; venue: VenueInfo; expires_at: string }>({ action: 'login', password })
export const venueSession = (session: string) => venueCall<{ venue: VenueInfo; expires_at: string }>({ action: 'session', session })
export const venueLogout = (session: string) => venueCall<Record<string, never>>({ action: 'logout', session })
export const venueCheck = (session: string, t: string) =>
  venueCall<{ result: BaristaResult; check_id?: string; name?: string; description?: string }>({ action: 'check', session, t })
export const venueConfirm = (session: string, checkId: string) =>
  venueCall<{ result: BaristaResult; redemption_id: string | null }>({ action: 'confirm', session, check_id: checkId })

// Admin (RLS: solo is_admin() escribe; las RPC lo exigen)

export interface PartnerVenue extends BenefitVenue {
  id: string
  active: boolean
}

export interface AdminBenefit extends BenefitInfo {
  active: boolean
  visible_from: string | null
  venue_ids: string[]
}

export async function listBenefitsAdmin(): Promise<AdminBenefit[]> {
  const { data, error } = await supabase
    .from('benefits')
    .select('id, slug, name, description, items, terms, active, weekdays, occurrences, starts_on, ends_on, visible_from, benefit_venues(venue_id)')
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []).map(({ benefit_venues, ...b }) => ({
    ...b,
    venue_ids: ((benefit_venues ?? []) as { venue_id: string }[]).map((v) => v.venue_id),
  })) as AdminBenefit[]
}

/** Crea (sin id) o actualiza un beneficio y sus locales. El slug se fija al crear: es el enlace de la ficha. */
export async function saveBenefit({ id, slug, venue_ids, ...fields }: Omit<AdminBenefit, 'id'> & { id?: string }): Promise<string> {
  let benefitId = id
  if (benefitId) {
    const { error } = await supabase.from('benefits').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', benefitId)
    if (error) throw new Error(error.message)
    await setBenefitVenues(benefitId, venue_ids)
    return benefitId
  }
  // Nace apagado y se enciende cuando ya tiene sus locales, para que nadie lo vea a medias.
  const insert = (s: string) => supabase.from('benefits').insert({ ...fields, slug: s, active: false }).select('id').single()
  let res = await insert(slug)
  if (res.error?.code === '23505') res = await insert(`${slug}-${Math.random().toString(36).slice(2, 6)}`)
  if (res.error) throw new Error(res.error.message)
  benefitId = res.data.id as string
  await setBenefitVenues(benefitId, venue_ids)
  if (fields.active) {
    const { error } = await supabase.from('benefits').update({ active: true }).eq('id', benefitId)
    if (error) throw new Error(error.message)
  }
  return benefitId
}

async function setBenefitVenues(benefitId: string, venueIds: string[]): Promise<void> {
  const { error: delErr } = await supabase.from('benefit_venues').delete().eq('benefit_id', benefitId).not('venue_id', 'in', `(${venueIds.join(',') || '00000000-0000-0000-0000-000000000000'})`)
  if (delErr) throw new Error(delErr.message)
  if (venueIds.length) {
    const { error } = await supabase
      .from('benefit_venues')
      .upsert(venueIds.map((venue_id) => ({ benefit_id: benefitId, venue_id })), { onConflict: 'benefit_id,venue_id', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
  }
}

const VENUE_FIELDS = 'id, name, address, instagram, maps_url, photo_path, hours, active'

export async function listPartnerVenues(): Promise<PartnerVenue[]> {
  const { data, error } = await supabase.from('partner_venues').select(VENUE_FIELDS).order('name')
  if (error) throw new Error(error.message)
  return (data ?? []) as PartnerVenue[]
}

export async function upsertPartnerVenue(v: Omit<PartnerVenue, 'id'> & { id?: string }): Promise<PartnerVenue> {
  const row = {
    name: v.name.trim(),
    address: v.address?.trim() || null,
    instagram: v.instagram?.trim() || null,
    maps_url: v.maps_url?.trim() || null,
    photo_path: v.photo_path,
    hours: v.hours,
    active: v.active,
    updated_at: new Date().toISOString(),
  }
  const q = v.id ? supabase.from('partner_venues').update(row).eq('id', v.id) : supabase.from('partner_venues').insert(row)
  const { data, error } = await q.select(VENUE_FIELDS).single()
  if (error) throw new Error(error.message)
  return data as PartnerVenue
}

/** Foto de portada de un local (bucket público, carpeta del admin). Devuelve la ruta. */
export async function uploadVenuePhoto(userId: string, blob: Blob): Promise<string> {
  const path = `${userId}/venues/${Date.now()}.jpg`
  const { error } = await supabase.storage.from(PHOTOS_BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
  if (error) throw new Error(error.message)
  return path
}

export async function adminSetVenuePassword(venueId: string, password: string): Promise<void> {
  const { error } = await supabase.rpc('admin_set_venue_password', { p_venue: venueId, p_password: password })
  if (error) throw new Error(error.message)
}

export interface VenueStatus {
  venue_id: string
  has_password: boolean
  password_updated_at: string | null
  active_sessions: number
}
export const adminVenueStatus = () => adminRpc<VenueStatus>('admin_venue_status')

export interface AdminRedemption {
  id: string
  redeemed_at: string
  period: string
  benefit_name: string
  venue_id: string
  venue_name: string
  user_id: string | null
  display_name: string
  email: string | null
  voided_at: string | null
  void_reason: string | null
}
export const adminBenefitRedemptions = (period: string | null, venueId: string | null) =>
  adminRpc<AdminRedemption>('admin_benefit_redemptions', { p_period: period, p_venue: venueId })

export async function adminVoidRedemption(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('admin_void_redemption', { p_id: id, p_reason: reason })
  if (error) throw new Error(error.message)
}

export const adminBenefitAttempts = (period: string) => adminRpc<{ stage: string; reason: string; n: number }>('admin_benefit_attempts', { p_period: period })

export interface VentipaySummary {
  active: number
  total: number
  last_sync_at: string | null
  allowlist_ventipay: number
}
export async function adminVentipaySummary(): Promise<VentipaySummary | null> {
  return (await adminRpc<VentipaySummary>('admin_ventipay_summary'))[0] ?? null
}

/** Sincroniza Ventipay ahora (la función acepta el JWT de un admin). */
export const syncVentipayNow = () =>
  invoke<{ active: number; upserted: number; demoted: number; allowlist_added: number; pages: number; ms: number }>('ventipay-sync', {})

/** Fechas en que aplica una regla (vista previa del admin). */
export async function benefitRuleDates(from: string, days: number, rule: Pick<BenefitInfo, 'weekdays' | 'occurrences' | 'starts_on' | 'ends_on'>): Promise<string[]> {
  const { data, error } = await supabase.rpc('benefit_rule_dates', {
    p_from: from,
    p_days: days,
    p_weekdays: rule.weekdays,
    p_occurrences: rule.occurrences,
    p_starts: rule.starts_on,
    p_ends: rule.ends_on,
  })
  if (error) throw new Error(error.message)
  return (data ?? []) as string[]
}

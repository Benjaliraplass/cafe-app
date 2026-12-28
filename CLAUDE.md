# Dripo (repo: cafe-app)

Dripo: app tipo Vivino para café de especialidad. PWA mobile-first. Dueño: Benjamín Lira Plass.
Idioma de todo (código, commits, UI, docs): español neutro. Sin emojis.

Fuente de verdad del proyecto:
- `docs/SPEC.md` — producto, arquitectura, modelo de datos, decisiones tomadas.
- `docs/ROADMAP.md` — fases, estado y qué sigue. Actualizarlo al cerrar cualquier tarea.

Este archivo lo leen tanto Claude en claude.ai (orquestador: Supabase, Netlify, GitHub) como
Claude Code en el computador de Benjamín (iteración local). Cualquier cambio de arquitectura
se escribe primero en `docs/SPEC.md` y después en código.

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | Vite 8 + React 19 + TypeScript, Tailwind v4 (`@tailwindcss/vite`), shadcn/ui (estilo new-york, componentes en `src/components/ui`, `components.json` listo para `npx shadcn add`), lucide-react, react-router-dom, vite-plugin-pwa, MapLibre GL + OpenFreeMap (mapa vectorial, sin API key) |
| Backend | Supabase (proyecto `cafe-app`, ref `pfpqqwvnfusxrttajndu`, región sa-east-1): Postgres + RLS, Auth, Storage, Edge Functions (Deno) |
| IA | Capa en `supabase/functions/_shared/ai.ts` con dos proveedores. Primario en producción: Anthropic `claude-haiku-5-5` (secrets `ANTHROPIC_API_KEY`, `AI_PROVIDER=anthropic`, `ANTHROPIC_MODEL`). Respaldo automático: Gemini (`GEMINI_API_KEY`, cadena `gemini-3.5-flash` → `gemini-flash-latest` → `gemini-3.5-flash-lite` → `gemini-flash-lite-latest`, timeout 20 s, reintentos ante 429/503). Si el primario falla, cae al otro; el usuario ve un mensaje corto y el detalle va al log. Cada llamada exitosa deja `IA ok: <proveedor> (<modelo>) <ms>` en los logs |
| Hosting | Netlify (cuenta benjamin@tostadoclub.com), sitio conectado al repo, build `npm run build`, publish `dist`, SPA redirect en `netlify.toml`. Dominio: https://dripocoffee.com (GoDaddy, DNS A + CNAME hacia Netlify; alias técnico https://sweet-faloodeh-218899.netlify.app) |
| Repo | github.com/Benjaliraplass/cafe-app, rama `main` deploya a producción |

## Estructura

```
src/
  lib/supabase.ts      cliente + helper de URL de fotos
  lib/types.ts         tipos compartidos (ScanResult, Coffee, CoffeeLog, Recipe, Cafe)
  lib/api.ts           TODAS las lecturas/escrituras a Supabase y llamadas a Edge Functions
  lib/image.ts         redimensiona fotos a JPEG base64 antes de enviarlas
  lib/countries.ts     lista de países (español) para tostador y nacionalidad
  lib/recommend.ts     "cafés que van contigo": orden por afinidad con los cafés bien puntuados
  lib/share.ts         Web Share API con fallback a portapapeles
  lib/analytics.ts     eventos de producto: track()/identify(), PostHog (carga diferida) + RPC track_event; atribución UTM/ref; refParam para enlaces compartidos
  lib/google.ts        Google Identity Services: carga del script, nonce, tipos (login con Google sin pasar por el dominio de Supabase)
  lib/geo.ts           distancia, geolocalización, geocodificación Nominatim, enlaces a mapas
  lib/taste.ts         perfil de gusto: tipos, etiquetas, inferencia desde el diario, texto para el prompt de recetas
  lib/grinders.ts      reconocimiento de molinos en el cliente: reexporta matchGrinders/suggestGrinderModels de supabase/functions/_shared/grinders.ts (misma lógica que el servidor)
  lib/brewFeedback.ts  feedback post-preparación: señales (ácido/amargo/débil/intenso/perfecto) -> ajuste único para la próxima vez (reglas A01-A24 de la KB) y texto para el prompt
  hooks/useAuth.tsx    sesión de Supabase + perfil (rol admin) en contexto
  lib/utils.ts         cn() (clsx + tailwind-merge)
  components/ui/       primitivos shadcn: button, input, textarea, select, label, badge, chip, card, skeleton, separator
  components/primitives.tsx  Field, Eyebrow, Title, SectionTitle, Rating, Spinner, ErrorBox, Empty, Photo, StatTile, KeyValue, CountrySelect
  components/CoffeeLogForm.tsx  formulario compartido de café + experiencia (Scan y EditLog)
  components/RecipeFeedback.tsx  "¿Cómo salió?" bajo cada receta guardada en el detalle: un chip + nota opcional, muestra "Próxima vez: ..."
  components/OriginStory.tsx  "De dónde viene" (país, región, finca) en el detalle y en /c/:id: lee get_origin_notes, pide a origin-story lo que falte; +OriginStoryView para preview
  components/EquipmentPicker.tsx  equipo para una receta: chips del perfil (toggle por receta), campo extra, tarjeta máquina/molino en espresso que se guarda al perfil; arma la línea para el prompt
  components/GrinderField.tsx  campo Molino de Perfil: sugiere modelos del catálogo kb_grinders y avisa si el molino está reconocido
  components/cards.tsx  HScroll, LogCard, FeaturedRecipeCard, SavedRecipeCard, CoffeeCard, CafeRow, SectionHeader, timeAgo (Inicio y listados)
  components/UpdateBanner.tsx  aviso "Hay una versión nueva" del service worker (registerType 'prompt'; el usuario decide cuándo recargar)
  components/AdminMetrics.tsx  pestaña Métricas de Admin: KPIs, viralidad, actividad, embudo, retención, top, usuarios, CSV (AdminMetricsView para preview)
  components/AdminBenefits.tsx  pestaña Café gratis de Admin: beneficio y regla de días (+vista previa), locales y contraseñas, canjes (CSV, anular), sincronizar Ventipay
  lib/benefit.ts       café gratis: tipos y textos (regla en palabras, motivos del barista); la decisión es del servidor
  pages/MiCafe.tsx     /mi-cafe: estado del beneficio y QR firmado que se renueva solo; +MiCafeView para preview
  pages/Barista.tsx    /barista (pública): contraseña del local, lector de QR (qr-scanner, lazy), verde/rojo y "Entregar café"; +BaristaView para preview
  components/TasteProfileCard.tsx  tarjeta + cuestionario del perfil de gusto (Perfil)
  components/CafeMap.tsx  mapa MapLibre (OpenFreeMap positron) con marcadores propios; PickLocationMap para fijar un punto
  components/Brand.tsx  Logo e Isotipo (SVG inline en currentColor) de la marca final; los íconos PWA y el favicon salen de la misma geometría
  components/Invites.tsx  invitaciones (Lote 10): InviteUnlockSheet (hoja "Desbloqueaste N"), InvitesRow (Perfil), shareInvite, InviteStrip
  components/Layout.tsx  Layout + BottomNav flotante "liquid glass" de 5 ítems con botón central "+" (hoja Escanear / Pedir receta) (utilidades `glass` / `glass-solid` en index.css)
  pages/Onboarding.tsx walkthrough de bienvenida (3 pantallas, una vez por cuenta: `profiles.onboarded_at`); Gate lo muestra antes de la app; +OnboardingView para preview
  pages/Landing.tsx    landing pública en `/` sin sesión (one pager; CTA a /unete y /entrar; en escritorio abren un QR); +LandingView para preview
  components/QrCode.tsx  QR con isotipo (uqr) + withQrUtm; lo usan DesktopGate y Landing (chunks lazy)
  pages/DesktopGate.tsx  escritorio (>=1024 px con mouse): invitación a abrir Dripo en el teléfono con QR (uqr, chunk aparte); +DesktopGateView para preview
  hooks/useIsDesktop.ts  media query de escritorio
  pages/Join.tsx       /unete: entrada a la beta por invitación (correo -> cuenta o lista de espera); +JoinView para preview
  pages/               Login (correo + Google, sin registro; en /entrar y en rutas privadas sin sesión), Inicio (+InicioView), Home = Mis cafés en /logs (+HomeView), Scan, EditLog, LogDetail (+LogDetailView, RecipeCard),
                       Recipes (+RecipesView), FeaturedRecipe (/r/:slug, /featured), PublicCoffee (/c/:id, /catalog), Privacy (/privacidad, pública), NewPassword (/nueva-contrasena: destino del enlace de recuperación y "Cambiar contraseña" desde Perfil), Explore (+ExploreView, mapa), NewCafe (/explore/new), Profile (+ProfileView), Admin (/admin, solo rol admin; lazy)
  pages/Preview.tsx    solo en dev: /preview?v=inicio|explore (+&offlinemap para QA sin red, +&nolocation, +&denied)|featured|coffee|home|detail(+&pending, +&fb, +&origin=loading|none)|edit|profile|scan|recipes|metrics|login|desktop|landing(+&qr=signup|login)|join(+&ref, +&status=invited|waitlist|exists)|unlock(+&n&total)|onboarding(+&step=0..2)|micafe(+&state, +&prelaunch, +&offline)|micafe-fecha (elegir fecha y regla)|barista(+&state, +&reason)|rule|empty|loading con datos de ejemplo (+&benefit[=redeemed|not_today|no_subscription|inactive_subscription] en inicio y profile)
supabase/
  tests/               pruebas SQL (begin ... rollback): beneficio_cafe_test.sql; grinders_test.ts (node --experimental-strip-types)
  migrations/          SQL versionado; se aplica con el MCP de Supabase o `supabase db push`
  templates/           plantillas HTML de correos de Auth (se pegan en Supabase → Email Templates; ver README)
  seed/                datos curados: recetas destacadas (idempotente por slug) y `kb_2026_11.sql` (KB de preparación, upsert por id; generado, no editar a mano); `kb_grinders_2026_12.sql` (catálogo de molinos con fuente, upsert por id; se edita a mano)
  functions/_shared/ai.ts          capa de IA (Gemini / Anthropic), JSON estructurado, reintentos, CORS
  functions/scan-label/            1 a 3 fotos de la bolsa -> JSON estructurado (combina las caras)
  functions/suggest-recipe/        café + método -> receta estructurada; el ajuste del molino sale de kb_grinders, nunca del modelo
  functions/_shared/grinders.ts    molinos: reconocer el del usuario, texto para el prompt y referencia de molienda final (puro, sin imports; lo importa también el frontend)
  functions/origin-story/          café -> textos de país/región (IA) y finca (IA + búsqueda web, solo con fuente) en origin_notes
  functions/join/                  beta por invitación: correo -> cuenta (inviteUserByEmail) o lista de espera
  functions/sync-allowlist/        recibe correos (n8n <- segmento Klaviyo YiM4pL) -> allowlist; auth por secret SYNC_KEY
  functions/benefit/               café gratis: estado de Mi café + token del QR (HMAC, secret BENEFIT_QR_SECRET)
  functions/venue/                 pantalla del barista: login del local, escanear (verifica) y confirmar (canjea)
  functions/ventipay-sync/         suscriptores activos de Ventipay -> ventipay_subscribers + allowlist; pg_cron cada 3 h (secret VENTIPAY_API_KEY)
  functions/_shared/               http.ts (CORS, utilidades), ventipay.ts (cliente de la API), benefit.ts (token y consulta en vivo)
netlify/edge-functions/og.ts   meta tags Open Graph para /r/* y /c/* (lee Supabase con la clave pública)
scripts/kb_seed.py     xlsx + JSON de `docs/kb/` -> `supabase/seed/kb_2026_11.sql` (tablas kb_sources, kb_methods, kb_recipes, kb_recipe_steps, kb_rules; ver SPEC §9)
docs/                  SPEC.md, ROADMAP.md, kb/ (investigación de recetas: xlsx, reglas JSON, notas)
```

## Convenciones

- Acceso a datos solo en `src/lib/api.ts`. Las páginas no llaman a `supabase.from` directamente (excepción puntual: subida de foto en Admin).
- Registro cerrado: la única puerta es `/unete` + Edge Function `join`. No reabrir `signUp` en el cliente.
- Rutas públicas (`/r/:slug`, `/c/:id`, `/privacidad`, `/nueva-contrasena`, `/unete`, `/entrar`, y `/` sin sesión = landing) viven fuera del Gate en `App.tsx` y deben funcionar sin sesión; todo lo demás exige login. Acciones de admin se protegen con RLS (`is_admin()`), no solo en la UI.
- Cada tabla nueva: RLS activado, políticas `to authenticated`, `(select auth.uid())` en vez de `auth.uid()`, índice en cada FK.
- Analítica: todo evento nuevo se declara en `EventName` (`src/lib/analytics.ts`) y en la taxonomía de `docs/SPEC.md` §8; se dispara con `track()` desde el contenedor (no desde la vista), sin PII en props.
- Edge Functions devuelven siempre `{ ok: true, data }` o `{ ok: false, error }` y manejan `OPTIONS`.
- Molinos: la IA nunca escribe clics, vueltas ni números de dial. El número sale de `kb_grinders` y cada rango lleva su fuente (SPEC §9). Sin fuente, sin rango.
- JSON estructurado desde la IA: definir el schema como tool (`input_schema`) y llamar `callStructured` (ver `_shared/ai.ts`); Gemini usa `responseSchema`, Anthropic `tool_choice` forzado. Nunca parsear texto libre.
- Marca: logo e isotipo d-gota (`@/components/Brand`), siempre en negro dentro de la app (`currentColor`). Cereza `#C8102E` (`--brand`, clase `bg-brand`) es el único acento: app icon y botón central Crear/Escanear. No usar el logo en cereza sobre blanco ni sumar otros colores de marca.
- UI: diseño V3 de Figma (claro, escala de grises, DM Sans). Tokens como variables CSS en `src/index.css` (`:root` light, `.dark` dark) mapeadas a Tailwind con `@theme inline`; nombres shadcn (`background`, `card`, `muted`, `border`, `primary`...) más `tertiary` y `border-strong`. Utilidad `eyebrow` para etiquetas en mayúsculas. Fuente única: DM Sans (Google Fonts, cargada en `index.html`).
- Componentes: usar `@/components/ui/*` y `@/components/primitives`. No crear estilos ad hoc si existe un primitivo. Nuevos componentes shadcn se agregan con `npx shadcn@latest add <nombre>` desde el computador (el registro no es accesible desde claude.ai).
- Vistas con datos las separamos en contenedor (fetch) + vista presentacional (`HomeView`, `LogDetailView`) para poder previsualizarlas en `/preview`.
- Commits en español, imperativo, cortos. Un cambio por commit.
- Alias `@/` apunta a `src/` (tsconfig + vite).
- Variables de entorno del frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_GOOGLE_CLIENT_ID`, `VITE_POSTHOG_KEY`/`VITE_POSTHOG_HOST` (opcionales) (ver `.env.example`). Nunca la service role key en el cliente.

## Comandos

```
npm install
npm run dev          # http://localhost:5173
npm run build        # tsc -b && vite build
npm run preview
```

Edge Functions: se despliegan desde el MCP de Supabase (claude.ai) o con `supabase functions deploy <nombre>`.
Migraciones: `supabase/migrations/*.sql` es el historial; aplicar con el MCP (`apply_migration`) o `supabase db push`.

## Qué NO hacer

- No exponer la API key de Gemini/Anthropic ni la service role key en el frontend.
- No crear tablas sin RLS.
- No cambiar el esquema sin agregar el archivo de migración correspondiente.
- No agregar dependencias pesadas de UI (MUI, Chakra). Tailwind + componentes propios.

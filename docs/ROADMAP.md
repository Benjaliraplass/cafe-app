# ROADMAP — Dripo

Estado por fase. Marcar con [x] al cerrar. Cada fase termina con deploy en Netlify y prueba en el teléfono de Benjamín.

## Fase 0 — Infraestructura (2026-11-09)

- [x] Proyecto Supabase `cafe-app` (sa-east-1)
- [x] Esquema inicial + RLS + bucket `coffee-photos`
- [x] Edge Functions `scan-label` y `suggest-recipe` desplegadas
- [x] Secret `GEMINI_API_KEY` cargado en Supabase (se cambió de Anthropic a Gemini)
- [x] Scaffold PWA: auth, diario, escaneo, detalle, recetas, explorar, perfil
- [x] Repo con CLAUDE.md, SPEC, ROADMAP
- [x] Sitio en Netlify (cuenta Tostado Club) conectado al repo, env vars y primer deploy: https://dripocoffee.com (alias técnico https://sweet-faloodeh-218899.netlify.app)
- [x] `scan-label` probado end-to-end con etiqueta sintética (200 OK, 6,9 s, todos los campos correctos)
- [x] `suggest-recipe` probado (200 OK, receta V60 coherente con el café) pero tardó 51 s
- [ ] Prueba end-to-end en teléfono: registro → escaneo real → guardar → receta
- [ ] Renombrar el sitio en Netlify (ej. `origen-cafe`) y borrar el sitio huérfano `origen-cafe-app` del team Global66

## Fase UI — Rediseño en escala de grises + shadcn/ui

- [x] Dirección visual definida: 3 variantes en Figma, elegida V3 (claro, DM Sans). Nombre: Dripo
- [x] shadcn/ui montado a mano (registro bloqueado desde claude.ai), tokens light/dark en CSS
- [x] Reimplementadas Login, Mis cafés, Confirmar café, Detalle, Explorar, Perfil según Figma V3
- [x] Barra inferior transparente con blur; íconos lucide-react; íconos PWA y favicon "Dripo"
- [x] Barra inferior flotante "liquid glass" (píldora con blur/saturación, ítem activo en negro) y barras de acción con la misma geometría
- [x] Marca final (2026-11-12): isotipo d-gota + logo a mano, paleta Cereza. `src/components/Brand.tsx`, favicon e íconos PWA (192/512/maskable/apple-touch) regenerados, logo en Login, botón central Crear/Escanear en cereza (`--brand`)
- [ ] Transiciones con framer-motion (instalado, sin usar aún)
- [ ] Prueba en teléfono del rediseño y ajustes finos
- [ ] Renombrar el sitio en Netlify (ej. `dripo-app`) y, cuando haya dominio, conectarlo

## Fase 1 — Diario + escaneo (MVP usable)

- [ ] Bajar latencia de `suggest-recipe` (51 s): probar `thinkingLevel`/`thinkingBudget` bajo en Gemini, acortar schema, o `gemini-3.5-flash-lite` primero para recetas; registrar modelo y ms por llamada en logs
- [ ] Pedir tildes explícitas en el prompt de recetas (Gemini devolvió "cafe", "extraccion")
- [x] Prompt de escaneo: si la fecha de tueste viene sin año ("26/10"), asumir el año en curso; además infiere el país del tostador
- [x] Subir límite de tokens de salida y tratar JSON inválido/truncado como reintentable (fix del error en etiqueta Asunto)

- [ ] Ajustar el prompt de `scan-label` con 10-20 etiquetas reales chilenas (Tostado Club, Pantera, otros)
- [x] Editar un registro existente (`/log/:id/edit`): puntaje (incluye volver a 0), foto, datos del café, país del tostador
- [x] País del tostador seleccionable (lista en `src/lib/countries.ts`)
- [x] Favoritos: corazón en lista y detalle, filtro "Favoritos" (`coffee_logs.is_favorite`)
- [x] Perfil: foto (bucket `avatars`), nombre y nacionalidad
- [x] Botón de feedback por correo en "Dripo · beta"
- [x] QA: build, capturas de todas las vistas en `/preview`, RLS verificado con SQL (usuario A edita lo suyo; usuario B no puede leer/editar registros, perfil, café ni avatar de A), advisors sin alertas nuevas
- [ ] Autocompletar tostador y café desde el catálogo al escribir (evitar duplicados)
- [ ] Vista de un café del catálogo: todos mis registros de ese café
- [ ] Estadísticas simples en Home: cafés este mes, origen más repetido, puntaje promedio
- [ ] Cerrar registros (beta por invitación) y lista de invitados
- [x] Google OAuth: proyecto Google Cloud `app-cafe`, app publicada (pantalla de consentimiento con política de privacidad en tostadoclub.com/pages/privacidad-dripo), proveedor habilitado en Supabase, Site URL y Redirect URLs configuradas. Probado en teléfono

## Lote 3 — Inicio, catálogo compartido, compartir y cafeterías (2026-11-10)

- [x] Bloque 0: roles admin (`profiles.role`, `is_admin()`), cafés publicables, `featured_recipes`, moderación de cafeterías; 17/17 pruebas RLS con usuarios simulados (se cerró un hueco: el autor podía autoaprobar su cafetería)
- [x] Bloque 1: Recetas con gramos como campo principal y personas a 200 ml; `suggest-recipe` v7
- [x] Bloque 2: pestaña Inicio (recetas destacadas, cafés que van contigo, accesos rápidos), barra de 5 ítems con Escanear central, fichas públicas `/r/:slug` y `/c/:id` con Compartir, `/featured`, `/catalog`, panel `/admin` (recetas destacadas y publicación de cafés), seed de 7 recetas destacadas (Hoffmann V60/Aeropress/prensa, Kasuya 4:6, Wendelboe V60, Kalita y espresso base de Dripo) en `supabase/seed/featured_recipes.sql`
- [x] Bloque 3: switch "Compartir mi registro" y botón Compartir en el detalle; Netlify Edge Function `og.ts` con meta tags OG para `/r/*` y `/c/*`
- [x] Bloque 4: Explorar con mapa (MapLibre GL + OpenFreeMap vectorial, estilo claro; marcadores propios, mi ubicación, "Buscar en esta zona"), lista ordenada por distancia, filtros, "Mis propuestas" con estado; `/explore/new` con geocodificación Nominatim y marcador arrastrable; pestaña Cafeterías en `/admin` (aprobar / rechazar con motivo); sección "Cafeterías cerca" en Inicio; Explorar, Admin y Preview en chunks aparte (bundle 586 → 296 KB)
- [ ] Aviso al admin cuando llega una cafetería nueva (hoy se ve el contador en `/admin`)
- [x] Seed inicial de cafeterías: 33 locales (4 en Pichilemu, 29 en Santiago) cargados aprobados desde la lista de Benjamín (`supabase/seed/cafes_2026_11.sql`). Cada local con enlace a su ficha de Google Maps (`cafes.google_maps_url`, seed `cafes_2026_11_google_maps.sql`). Pendiente: Instagram de cada local
- [x] Bloque 5: login con Google vía Google Identity Services (`VITE_GOOGLE_CLIENT_ID` en Netlify)
- [ ] Fotos para las recetas destacadas (subirlas desde `/admin`)

## Lote 4 — Mapa pulido, perfil de gusto y acceso a Recetas (2026-11-10)

- [x] Mapa: burbuja anclada al pin (tipo, nombre, dirección, Ver en Google Maps), sin recentrar al seleccionar, pin SVG estable, tocar el mapa cierra
- [x] Perfil de gusto: tabla privada `taste_profiles` (4/4 pruebas RLS), cuestionario de 6 preguntas, inferencia desde el diario (familias de sabor desde notas de cata), uso en recetas ("Usar mi perfil de gusto") y en Cafés que van contigo
- [x] Recetas visibles: botón central "+" con hoja Escanear / Pedir receta; tarjeta "Receta para hoy" en Inicio (2 toques hasta la receta); bloque de receta bajo la ficha en el detalle; "Recetario" en Mis cafés
- [ ] Instagram de las cafeterías del seed; fotos de recetas destacadas
- [x] Dominio propio `dripocoffee.com` conectado a Netlify (GoDaddy: A + CNAME), certificado Let's Encrypt; política de privacidad dentro de la app en `/privacidad` (enlazada desde Login y Perfil) y declarada en Google Cloud
- [x] Login con Google vía Google Identity Services (`signInWithIdToken`); la pantalla de Google muestra dripocoffee.com. Probado en teléfono (2026-11-10). Opcional: verificación de marca en Google para mostrar el nombre "Dripo"

## Lote 5 — Datos y analítica (2026-11-10)

- [x] Arquitectura en SPEC §8: producto / eventos / derivados; taxonomía de 25 eventos; definición de activado (primer café guardado)
- [x] Tabla `events` (RLS cerrada) + RPC `track_event` + funciones `admin_user_facts`, `admin_daily_metrics`, `admin_funnel`, `admin_retention`, `admin_top`; pruebas con usuarios simulados
- [x] `src/lib/analytics.ts`: PostHog (carga diferida) + Supabase, id anónimo, sesión, UTM/ref de primer toque; instrumentación completa; `?ref=` en enlaces compartidos
- [x] Pestaña Métricas en `/admin`: usuarios, activación, viralidad (factor K), actividad diaria, embudo, retención semanal, top, lista de usuarios y export CSV (`/preview?v=metrics`)
- [x] PostHog activo (proyecto Dripo, US Cloud, id 725420; `VITE_POSTHOG_KEY` en Netlify). Dashboard "Dripo — Crecimiento" (https://us.posthog.com/project/725420/dashboard/2331176): DAU, registros, embudo de activación, retención semanal, escaneos y recetas (éxito/fallo, latencia p90), viralidad, fuentes UTM, PWA vs navegador, fichas y cafeterías más vistas
- [ ] Cuando haya volumen: materializar `daily_metrics` con `pg_cron`; alertas (caída de activación, errores de escaneo)

## Lote 6 — Robustez de IA y puntaje SCA (2026-11-10)

- [x] `ai.ts`: respaldo cruzado Gemini → Anthropic cuando hay `ANTHROPIC_API_KEY`; mensaje corto al usuario, detalle en logs; se retira `gemini-2.5-flash` (404 para cuentas nuevas)
- [x] `coffees.sca_score`: la IA lo lee de la etiqueta (`scan-label` v8), campo en el formulario, visible en el detalle y la ficha pública
- [x] Proveedor primario Anthropic `claude-haiku-5-5` (secrets cargados 2026-11-11, USD 20 de crédito); Gemini queda de respaldo. Log `IA ok` por llamada
- [ ] Renovar `ANTHROPIC_API_KEY` antes del 1 de marzo de 2027 (vence)

## Lote 7 — Base de conocimiento de preparación (2026-11-10)

Decisión: la KB es contexto de referencia con fuentes citables; no cambia ni limita al generador de recetas.

### 7a — Ingesta
- [x] `docs/kb/`: xlsx de investigación, JSON de reglas y notas de implementación
- [x] Migración `kb_recetas`: `kb_sources`, `kb_methods`, `kb_recipes`, `kb_recipe_steps`, `kb_rules` (RLS: lectura pública, escritura admin; índices en FKs)
- [x] `scripts/kb_seed.py` → `supabase/seed/kb_2026_11.sql` (48 fuentes, 21 métodos, 61 recetas de 33 autores, 236 pasos, 71 reglas); aplicado en producción; integridad verificada (pasos, sumas de agua, FKs)
- [x] QA REST desde dripocoffee.com: lectura anónima OK, inserción anónima bloqueada (401)
- [x] URLs de `kb_sources` verificadas (2026-11-11): 45 responden (`url_status` 200); 3 PDFs (S008 SCA two-cup, S045 SCA CHB, S048 Espresso Compass) rechazan la lectura automática (`url_status` 0, revisar a mano); S032 (video moka de Hoffmann) responde pero el título leído no coincide: confirmar el ID
- [x] `is_featured` en las recetas de la KB que coinciden con las destacadas (V60-001 Hoffmann, V60-003 Kasuya, PO-001 Wendelboe; AeroPress Hoffmann no tiene equivalente en la KB)

### 7b — Generador con referencias
- [ ] `suggest-recipe` v3: 2-3 recetas de la KB como contexto + principios; retirar las escuelas fijas del prompt; salida con `base_recipe_id`, `source_url`, `assumptions`, `confidence`
- [ ] UI: "Referencia: autor, receta · ver fuente" en la receta; clics de molienda solo si el molino coincide
- [ ] Script de evaluación con los 22 casos de `coffee_kb_implementacion.md`
- [ ] Recetario público con las 61 recetas de la KB

### 7c — Loop de feedback (2026-11-11)
- [x] Tabla `recipe_feedback` (RLS dueño) y `lib/brewFeedback.ts`: señal + método → un ajuste (A01-A09, A12, A13)
- [x] "¿Cómo salió?" bajo cada receta guardada: un chip, nota opcional, "Próxima vez: ..."; evento `recipe_feedback_given`
- [x] `suggest-recipe` v13 acepta `previous_feedback` y aplica solo ese ajuste al regenerar desde el detalle del café
- [x] El feedback también llega al wizard de Recetas cuando se elige el mismo café y método (2026-11-12)

## Lote 9 — Feedback de usuarios (2026-11-12)

- [x] Recuperar contraseña: "¿Olvidaste tu contraseña?" en Login, pantalla `/nueva-contrasena`, "Cambiar contraseña" en Perfil
- [ ] Benjamín: confirmar `https://dripocoffee.com/**` en Supabase → Authentication → URL Configuration → Redirect URLs
- [x] Plantillas de correo de Auth en `supabase/templates/` (confirmar cuenta, recuperar contraseña, cambio de correo), marca nueva, logo en `public/email/logo.png`
- [ ] Benjamín: dominio verificado en Resend (hecho 2026-11-12); falta SMTP en Supabase (host smtp.resend.com, puerto 465, usuario `resend`, contraseña = API key, remitente hola@dripocoffee.com) y pegar las 4 plantillas con sus asuntos en Authentication → Emails → Templates (incluye Invite user)
- [x] Receta desde un café: el detalle ya no tiene mini-formulario; "Pedir receta a medida" abre el wizard del menú con el café elegido (método → cantidad → afinemos). Un solo flujo en toda la app
- [x] Wizard paso 1: un toque en el café elige y avanza (sin Continuar al final de la lista); hasta 20 cafés, de más nuevo a más antiguo por fecha de escaneo
- [x] Tras guardar desde el wizard: "Ver el café y sus recetas"

## Lote 11 — Feedback de Benjamín 2026-11-13

- [x] Explorar: con ubicación, lista por cercanía y mapa al usuario (arreglado el botón "Mi ubicación", que no volaba la segunda vez); sin ubicación, Providencia por defecto y fila "Mostrando Santiago · Activa tu ubicación"
- [x] 19 cafeterías y tostadurías de regiones cargadas (Viña del Mar 3, Valparaíso 4, Iquique 3, Rancagua 3, Concepción 6; `supabase/seed/cafes_2026_11_regiones.sql`)
- [x] Precio en cualquier moneda (selector CLP/USD/EUR/ARS/PEN/COP/MXN/BRL/UYU/BOB/PYG/GBP, decimales, recuerda la última)
- [x] Escaneo con hasta 3 fotos (frente, dorso, otra etiqueta): la IA combina; la segunda lectura solo rellena vacíos; portada elegible
- [ ] Probar en el teléfono: escaneo con 2 fotos y permiso de ubicación en Explorar

## Lote 12 — QA en Safari iOS con el simulador (2026-11-13)

Desarrollo local con Claude Code y Xcode: servidor `dripo-dev` (`.claude/launch.json`), simulador iPhone 17 (iOS 27.2), probado en Safari y como app instalada en la pantalla de inicio. `/preview?v=...&vp` agrega un overlay de diagnóstico (alto del viewport fijo, `dvh`/`svh`/`lvh`, zona segura) con selector de vista, útil dentro de la app instalada que no tiene barra de direcciones.

- [x] Barras de acción fijas (Guardar café en Escanear, Guardar cambios en Editar) ocultan la barra inferior mientras están en pantalla (`[data-action-bar]` + `:has()` en `index.css`); antes se apilaban y el vidrio dejaba ver las sombras de la navegación y el brillo rojo del botón central
- [x] Filas de cafeterías (Explorar, "Cafeterías cerca" en Inicio): el divisor se curvaba por el `rounded-2xl` del `li` y parecían tarjetas con sombra; ahora el divisor es recto y el resaltado activo va en un contenedor interno
- [x] Campo de fecha (Fecha de tueste): en Safari iOS ignoraba el ancho de la columna y tapaba "Finca"; `appearance: none` en inputs de fecha/hora
- [x] Sombra de la barra inferior cortada en línea recta en Safari (reportado por Benjamín en su iPhone): el área fija termina 12 px bajo la barra y Safari pinta su zona encima; sombras del vidrio y brillo del botón central ahora se desvanecen en ~12 px
- [x] Barra de Safari quedaba gris tras cerrar la hoja "Crear" (Safari 26 tiñe con el fondo de los elementos fixed): el velo de las hojas va en un hijo absoluto. Mientras la hoja está abierta, la barra de Safari queda clara
- Hallazgos sin cambio (comportamiento de Safari 26+): en el navegador la barra de Dripo queda sobre la barra flotante de Safari y no puede bajar más (el viewport fijo termina ahí; con la barra contraída queda una franja con el difuminado de Safari). En la app instalada llega al borde con la zona segura de 34 pt
- [ ] Decidir: en la app instalada la barra de estado queda fuera del viewport (estilo `default`), así que el fondo de la hoja "Crear" y las fotos de portada no la cubren. Alternativa `black-translucent` deja el contenido bajo la barra de estado pero con texto blanco, ilegible sobre fondo claro

## Lote 17 — Landing pública (2026-11-18)

HU de Benjamín: quien entra a dripocoffee.com llegaba directo al login. Una landing que cuente qué es Dripo, con todos los CTA a crear cuenta o iniciar sesión; en escritorio, QR al tocar los CTA.

- [x] `pages/Landing.tsx` (contenedor + `LandingView`), lazy: hero, marquesina de campos de la etiqueta, cómo funciona, recetas e IA, cómo se arma una receta, bento, preguntas, CTA final y pie. Animaciones solo sin "reducir movimiento"
- [x] Rutas: `/` sin sesión → landing (standalone → login); `/entrar` → login; enlaces "Entrar" de `/unete` y `/nueva-contrasena` apuntan a `/entrar`
- [x] Escritorio: la landing se muestra y los CTA abren el QR (`components/QrCode.tsx`, compartido con `DesktopGate`)
- [x] Eventos `landing_viewed` y `landing_cta_clicked`; `/preview?v=landing`
- [x] QA en el navegador (375 px y 1440 px): navegación a `/unete` y `/entrar`, QR en escritorio, eventos en `track_event`
- [x] Fotos de Benjamín (8, carpeta "fotos sitio web") en `public/fotos/`: hero (vertido en vaso), fondo del escaneo (granos), galería (espresso, bloom, gota, granos), panel de recetas (Origami), sección Tostado Club (caja), CTA final (goteo) y miniaturas de las tarjetas de ejemplo
- [x] App: login con la foto del bloom (`public/hero.jpg`), cabecera con foto en `/unete`, imagen para compartir `public/og.jpg` 1200×630 (`index.html` y `og.ts`)
- [x] Marquesina con los últimos cafés escaneados (lectura pública de `coffees` + `roasters`, filtrada en `api.ts`; `/preview?v=landing&norecent` para el respaldo)
- [ ] Si se cuelan cafés que no deben salir en la landing (saborizados, cadenas), sumar una columna para ocultarlos o usar solo los publicados en el catálogo
- [ ] Benjamín: confirmar los derechos de la foto de portada (`public/fotos/portada.jpg`, "Coffee Photography _ Glass Carafe Pour Motion Shot", autor desconocido, descargada de internet) antes de publicar; si no, reemplazarla por una propia. Solo existe en 736 px de ancho
- [ ] Benjamín: confirmar textos ("Gratis durante la beta", sección "Hecha por Tostado Club", Tostado Club como tostador de ejemplo)
- [ ] QA en Safari del simulador antes de publicar
- [ ] Medir conversión: `landing_viewed` → `landing_cta_clicked` → `join_submitted`

## Lote 16 — Sobre su origen (2026-11-16)

HU de Benjamín: tras escanear, y en el café ya escaneado, un texto corto sobre el país, la región y la finca, siempre verdadero (si no hay información de la finca, se omite). Para educar: quien sabe más valora más el buen café.

- [x] Diseño en SPEC (§4 `origin_notes`, §5 `origin-story`, §8 eventos `origin_viewed` / `origin_source_clicked`)
- [x] Migración `20261116120000_origin_notes.sql`: tabla con clave normalizada compartida entre cafés, `origin_keys_for_coffee()`, RPC `get_origin_notes()` (anon y authenticated)
- [x] Edge Function `origin-story`: país y región con `callStructured`; finca con Claude + `web_search` y solo fuentes que aparecieron en la búsqueda (sin fuente: `found = false`, no se muestra)
- [x] Tarjeta "De dónde viene" (`OriginStory`) en el detalle y en `/c/:id`; país y región llegan antes que la finca; admin puede ocultar un texto; `/preview?v=detail&origin=loading|none`
- [x] QA visual en Safari del simulador (con datos de ejemplo)
- [x] Migración aplicada y `origin-story` desplegada (v3). Probada con 4 cafés reales: país/región ~5 s, finca 12-18 s. Finca Milán (Pereira), La Valentina (Montecillos) y Montalván (Cajamarca, la etiqueta decía "Moltanvan") con fuentes; El Jardín (Honduras, sin región ni productor) queda omitida
- [x] Primera ronda de prompts: la finca describía lotes puntuales y contradicciones entre fuentes, y El Jardín se atribuía a una finca homónima. Corregido y regenerado
- [ ] Pendiente menor: país y región salen del conocimiento del modelo (Haiku), no de fuentes; pueden generalizar (ej. "suelos volcánicos"). Si molesta, pasar `place` también por búsqueda web
- [ ] Pendiente menor: el dato curioso del país y el de la región pueden repetirse (Colombia y Eje Cafetero citan ambos a la UNESCO)

## Lote 15 — Día del lanzamiento (2026-11-14)

Envío a clientes de Tostado Club el 14-11 ~10:00. A las 10:40: 74 cuentas creadas, 59 entraron, 11 con café, 4 en lista de espera, 0 errores en `join`.

- [x] Bienvenida saltada: en "Crear cuenta" se llamaba `refreshProfile` capturado antes de la sesión (userId null), que borraba el perfil y el Gate entraba directo a Inicio sin walkthrough. `refreshProfile` ahora lee la sesión actual. Los 42 afectados: a los que ya guardaron un café se les marcó `onboarded_at` (no tiene sentido darles la bienvenida después); el resto la ve al volver a abrir
- Hallazgos de Auth en las primeras horas: 223 intentos de login con contraseña sin tener cuenta y 206 de Google sin cuenta ("Signups not allowed"); ambos muestran "Pide tu invitación" → `/unete`. Tickets típicos (ej. TC-131): el cliente va a la pantalla de entrada en vez de `/unete`
- [x] Login como puerta (tickets TC-138/139/141/143; a las 13:30 eran 281 logins con contraseña sin cuenta, 250 de Google rechazados y 129 recuperaciones a correos sin cuenta, que no enviaban nada):
    - Google sin cuenta: se consulta `join` con el correo de Google; si está en la lista blanca queda invitado y se entra con Google de inmediato (Supabase une Google a la cuenta invitada)
    - "¿Olvidaste tu contraseña?": pasa primero por `join` (con cuenta: enlace de recuperación; en lista sin cuenta: correo para crearla; si no: lista de espera)
    - "Correo o contraseña incorrectos" ofrece "crea tu cuenta" con el correo precargado en `/unete` (estado de navegación, no URL); tarjeta "¿Primera vez en Dripo?" arriba del formulario
    - `join_submitted` con `via: login_google | login_reset`
- [x] Crear cuenta: el enlace del correo se acepta siempre aunque el navegador tenga otra sesión abierta (antes la contraseña o Google se aplicaban a esa otra cuenta)
- [x] Registro abierto por hoy (pedido de Benjamín): `join_open()` = true, `/unete` invita a cualquier correo nuevo. Probado: correo fuera de la lista -> invitado; cuenta existente -> entrar; invitado sin confirmar -> reenvío
- [ ] Cerrar el registro abierto: `join_open()` -> false y, si se activó, apagar "Allow new users to sign up" en Supabase. Decidido por Benjamín 2026-11-24: sigue abierto por ahora
- [ ] 7 en lista de espera hoy antes de abrir (2 con `@gmail.con`): decidir si invitarlos
- Causa de fondo: el WhatsApp enlazó a `dripocoffee.com` (sin `/unete` ni UTM): 639 personas abrieron `/` y 16 `/unete`. Para próximos envíos usar el enlace de campaña

## Lote 14 — QA antes del WhatsApp a clientes de Tostado Club (2026-11-13)

Enlace de la campaña: `https://dripocoffee.com/unete?utm_source=whatsapp&utm_medium=broadcast&utm_campaign=tostado_club`

- [x] Campos a 16 px (iOS hacía zoom al escribir y la página quedaba ampliada)
- [x] Vista previa en WhatsApp: imagen con URL absoluta, `og:url`, título "Únete a Dripo" en `/unete`
- [x] `/unete`: pista "usa el correo con el que compras en Tostado Club" solo desde la campaña; aviso de Spam/Promociones; "Probar con otro correo" en lista de espera
- [x] `join` reenvía la invitación a quien fue invitado y nunca confirmó (estado `pending`); `join` y `sync-allowlist` con `verify_jwt = false` en `config.toml`
- [x] Crear cuenta: el enlace del correo (`token_hash`) se valida al guardar (los escáneres de Outlook ya no lo gastan); pide el nombre; marca `password_set` y el Gate devuelve a "Crea tu cuenta" a un invitado sin contraseña; errores en español; "Pedir un enlace nuevo" si venció
- [x] Escanear: "Volver" descarta el escaneo; errores de red en español; la bienvenida ya no muestra Inicio un instante ni se puede tocar dos veces; aceptar invitación cuenta como `signup_completed`
- [ ] Benjamín: Supabase → Authentication → Rate Limits → emails por hora (viene en 30) a 1.000 o más
- [ ] Benjamín: Resend con plan que cubra el pico (el gratis tiene 100 al día) y click tracking apagado
- [ ] Benjamín: Supabase → Email OTP Expiration = 86400 (el correo dice "vence en 24 horas")
- [ ] Benjamín: después del deploy, pegar `invitacion.html` y `recuperar-contrasena.html` en Supabase → Emails → Templates
- [ ] Benjamín: revisar tier y tope de gasto de Anthropic

## Lote 13 — Escritorio a teléfono (2026-11-13)

- [x] En escritorio, pantalla "Tu diario de café vive en tu bolsillo" con QR a la misma URL (+ `utm_source=desktop&utm_medium=qr`), pasos para agregarla al inicio y maqueta del teléfono (`/preview?v=desktop`)
- [x] Siguen en escritorio: fichas `/r` y `/c`, `/privacidad`, `/nueva-contrasena`, `/unete`, `/admin`. Sin opción de continuar en el navegador (la app no se usa en un computador)
- [x] Evento `desktop_gate_viewed`
- [ ] Medir cuántos escanean el QR (`app_opened` con `utm_source=desktop`) frente a las vistas de la pantalla

## Lote 10 — Beta por invitación (2026-11-12)

Decisión: lanzar a clientes de Tostado Club (cualquiera con una compra) y que solo ellos inviten. 3 invitaciones con el primer café, +2 con la primera receta. Lista de espera desde el día 1. Sin premios por invitar.

- [x] Esquema: `profiles.invite_code/invites_total/invites_seen/invited_by/is_founder`, `allowlist`, `waitlist`, `refresh_invites()` con triggers, RPCs `my_invites`, `mark_invites_seen`, `invite_info`, `join_decision`, `admin_invite_stats`; cuentas existentes marcadas fundadoras con su cupo
- [x] Edge Function `join` (correo → cuenta por `inviteUserByEmail` o lista de espera)
- [x] Edge Function `sync-allowlist` (recibe correos → allowlist) + flujo n8n diario desde el segmento de Klaviyo `YiM4pL` (8.774 compradores al 2026-11-12). Sin app en Shopify (decisión de Benjamín)
- [x] App: `/unete` (+JoinView para preview `?v=join`), Login sin registro, "Crea tu contraseña" en `/nueva-contrasena` para invitados, hoja de desbloqueo (`?v=unlock`), fila Invitaciones en Perfil, barra "X te invita" en fichas públicas, `?ref=` = `invite_code`, eventos, Admin → Invitaciones
- [x] Plantilla "Invite user" (`supabase/templates/invitacion.html`)
- [ ] Benjamín: Supabase → Authentication → Sign In / Providers → Email → apagar "Allow new users to sign up" (desde ese momento solo entra quien pasa por `/unete`)
- [x] `SYNC_KEY` en Supabase y credenciales en n8n (Klaviyo lectura con permisos segments:read + profiles:read; Header Auth `x-sync-key`)
- [x] Cron y `sync_key()` retirados (`20261112130000_sync_allowlist_via_n8n.sql`)
- [x] Primera carga 2026-11-12: 8.774 correos en `allowlist`; `join_decision` probada (existente / lista blanca / código con cupo / sin cupo → espera / sin nada → espera)
- [ ] Prueba completa desde el teléfono: `/unete` con correo de cliente → correo → contraseña → bienvenida → primer café → hoja de 3 invitaciones → compartir → amigo entra por el enlace
- [ ] Correo de lanzamiento a clientes de Tostado Club (Klaviyo) con enlace a `https://dripocoffee.com/unete?utm_source=klaviyo&utm_campaign=lanzamiento`
- [ ] Más adelante: abrir rondas desde la lista de espera (función admin que invita a los N más antiguos), posición en la lista, invitaciones extra por hitos

## Lote 8 — Equipo en recetas (2026-11-11)

- [x] `EquipmentPicker`: el paso 4 del wizard y el bloque de receta del detalle muestran el equipo del perfil como chips (un toque lo deja fuera solo en esa receta) y un campo "Algo más para esta receta"; desaparece el texto del prompt en pantalla
- [x] Espresso sin máquina o molino en el perfil: tarjeta "¿Con qué haces espresso?"; lo escrito se guarda en el perfil al generar
- [x] `suggest-recipe` v9: adapta la receta a la máquina y advierte cuando el molino no es apto para espresso
- [x] Política de privacidad: proveedores por categoría (sin stack) y uso agregado para mejorar la app; doc editable en claude.ai
- [x] Café "por probar": "Ya lo probé / Todavía no" al escanear, píldora en tarjetas y detalle, "¿Ya lo probaste?" que abre Mi experiencia, aviso tras guardar receta, Receta para hoy prioriza el pendiente (feedback de usuario)
- [x] Inicio: píldora de números bajo el saludo (cafés · recetas · semanas) y corrección del hueco doble
- [x] Inicio: sección "Tus recetas" (Receta para hoy + guardadas en scroll horizontal); cafeterías sin ubicación ordenadas por las últimas agregadas
- [x] Banda "Hay una versión nueva" (service worker en modo prompt) para que los deploys no confundan en el beta
- [x] Cuadro de molienda: en la tarjeta va solo la primera idea ("Media"); el detalle debajo. El prompt pide `grind` de 1-3 palabras y el matiz en `grind_reference`

## Fase 2 — Recetas

- [x] Pestaña "Recetas" con wizard de 4 pasos (café escaneado u otro → familia + dripper → tazas o gramos → equipo y preferencia) y recetario de guardadas
- [x] `suggest-recipe` v2: familia de método, dripper, cantidad, preferencia; prompt con principios de Hoffmann, Wendelboe y Diego Campos
- [ ] Explorar sale de la barra mientras no tenga datos; vuelve en Fase 3

- [x] "Mi equipo" en Perfil (molino, drippers, máquina, otros) → el wizard muestra tus drippers primero y manda el equipo a la receta; el detalle del café también lo usa
- [ ] Temporizador paso a paso dentro de la receta
- [ ] Feedback de la receta (me gustó / muy ácido / muy amargo) para iterar el prompt
- [ ] Recetas por origen sin registro (pantalla "¿qué café tienes?")

## Fase 3 — Explorar Chile

- [ ] Seed curado: ~100-150 cafeterías y tostadurías (Santiago + regiones) con comuna, Instagram, coordenadas
- [ ] Mapa (Leaflet + OpenStreetMap, sin costo) y filtro por comuna/tipo
- [ ] Alta de lugares por usuarios + cola de moderación
- [ ] Ligar `cafes` con `roasters` para "dónde comprar este café"

## Fase 4 — Marca y lanzamiento

- [ ] Nombre final, dominio, íconos y splash
- [x] Onboarding de 3 pantallas (2026-11-11): valor en cada pantalla, chips de métodos que van al perfil, cierre en "Escanear mi primer café", Saltar siempre visible, una vez por cuenta (`profiles.onboarded_at`), eventos de completado/salto
- [ ] Política de privacidad y términos
- [ ] Social (decidido 2026-11-11, modelo Untappd): se activa con +2.000 usuarios, no antes; un feed vacío daña la app
    - Etapa 1 (puede ir antes, como viralidad): perfil público `/u/:handle` con handle único, switch "perfil público" en Perfil, línea de números, registros marcados públicos, recetas elegidas, perfil de gusto; enlace con `?ref=`
    - Etapa 2 (+2.000 usuarios): seguir, feed "De quienes sigues" en Inicio con registros públicos (check-in = café + puntaje + notas + receta), una reacción tipo kudos; sin comentarios ni mensajes; bloqueo y reporte mínimos; política de privacidad actualizada
    - Señal para adelantar la etapa 2: >30 % de usuarios comparte algo (`share_clicked`) y los enlaces traen registros (`share_link_opened` → signup)
- [ ] Evaluar Capacitor para App Store / Play Store

## Beneficio café gratis Tostado Club (rama `feat/cafe-gratis`, 2026-12-09)

- [x] Consulta a la API real de Ventipay: estados, forma de una impaga (`past_due`/`unpaid`), correo vía `expand[]=customer`
- [x] Migración: suscriptores, beneficio genérico con regla de días, locales, sesiones del barista, verificaciones, canjes con índice único por mes, rechazos, RPC de admin, pg_cron de sincronización
- [x] Pruebas SQL (regla de días, mes en Santiago la noche del último día, límite mensual, confirmación doble, vencimientos, login con bloqueo), corridas en una transacción que se deshace
- [x] Edge Functions `benefit`, `venue`, `ventipay-sync` y consulta en vivo en `join`
- [x] Mi café, pantalla del barista (`/barista`), Admin → Café gratis, tarjeta en Inicio y fila en Perfil, eventos
- [x] Migraciones aplicadas en producción (2026-12-09, versiones 20261209201651 y siguiente) y funciones `benefit`, `venue`, `ventipay-sync` y `join` desplegadas; cron `ventipay-sync` programado
- [x] Secrets en Supabase: `VENTIPAY_API_KEY` y `BENEFIT_QR_SECRET`
- [x] Sincronización con Ventipay corriendo cada 3 h (2026-12-21: 2.659 suscriptores activos, 269 con cuenta en Dripo)
- [x] Dirección y contraseña de Below MUT cargadas; locales y beneficio legibles solo por admin (migración 20261210120000)
- [x] QA 2026-12-21: pruebas SQL corridas contra producción (todas pasan, sin dejar datos); funciones desplegadas iguales al repo
- [x] Beneficio encendido con inicio el martes 2026-12-22 (`starts_on`); antes de esa fecha Mi café muestra "Hoy no aplica · próximo día martes 22"
- [x] Canje real en producción (2026-12-21): QR de Mi café en el simulador escaneado con un teléfono en `/barista`, verde, "Entregar café", un solo canje en Below MUT y Mi café pasó a "Ya canjeado". Se anuló como prueba y el inicio volvió al 2026-12-22
- [x] Textos por estado (2026-12-21): Inicio y Perfil dicen "Canjea aquí tu café gratis", "Ya usaste tu café de [mes]", "Tu café gratis: [día]" o "Beneficio bloqueado" (la tarjeta se ve para todos con el beneficio activo); Mi café muestra "Canjéalo en Below MUT · Cómo llegar" bajo el título y, sin suscripción, "Beneficio bloqueado" con botón a la suscripción de Tostado Club (UTM, evento `benefit_subscribe_clicked`), aviso del correo y "Volver a revisar" (Ventipay en vivo). Migración `20261221120000_beneficio_pista_estado.sql`
- [x] Texto antes del inicio (2026-12-21): "Disponible desde el [día]" en vez de "Hoy no aplica / todos los días"
- [x] Primer día (2026-12-22): QA en producción y primer canje de un cliente real en Below MUT
- [x] Suscripción no activa (2026-12-22): el texto ya no asume un pago pendiente (4 de 4 revisadas en Ventipay estaban canceladas o pausadas) y suma el botón para volver a suscribirse
- [x] Apagado en producción el 2026-12-23 a la espera de la próxima promoción. Total: 6 cafés entregados, todos el 2026-12-22 en Below MUT, sin rechazos
- [ ] Teléfono de Below MUT: abrir dripocoffee.com/barista, entrar con la contraseña del local y permitir la cámara para el sitio
- [ ] Avisar a los suscriptores: crear cuenta en dripocoffee.com/unete con el correo de la suscripción y mostrar Mi café en Below

## Beneficios: varios a la vez (rama `feat/beneficios`, 2026-12-28)

- [x] Migración `20261228150000_beneficios_varios.sql`: ficha del beneficio (`items`, `terms`, `visible_from`) y del local (foto, horario, Instagram, Maps), `benefits_for_user()`, `my_benefits()`
- [x] Beneficio de Andariego Coffee Roasters (2 al 31 de enero de 2027), programado para aparecer el 2 de enero
- [x] `/beneficios`, `/beneficios/:slug` con "Activar beneficio", sección en Inicio, fila en Perfil, `/mi-cafe` redirige
- [x] Admin → Beneficios: crear, editar y duplicar; ficha del local
- [x] Pruebas SQL (PGlite) y de la Edge Function `benefit` con dobles, incluida la llamada de la app anterior
- [x] Producción (2026-12-28): migración aplicada y función `benefit` v4 desplegada. Con las 416 cuentas reales: nadie ve nada hasta el 1 de enero; el 2 de enero 289 la tienen disponible y 127 bloqueada (sin suscripción activa); el 1 de febrero desaparece. La app anterior sigue funcionando
- [x] Merge a `main` (2026-12-28, PR 20): páginas publicadas; con sesión real la lista está vacía hasta el 2 de enero
- [x] Beneficio de Bourbon Coffee Roasters (Ñuñoa, 2 al 31 de enero de 2027): migración `20261229120000_beneficio_bourbon.sql` y prueba de los dos a la vez
- [x] Migración de Bourbon aplicada en producción (2026-12-29): el 2 de enero 291 de 421 cuentas tendrán disponibles los dos beneficios; hasta entonces no se ven
- [x] Los dos beneficios se anuncian desde el 2026-12-29 (`visible_from` vacío en producción): los ven las 421 cuentas en Inicio y Beneficios con la etiqueta «Próximamente · 2 de enero»; se canjean desde el 2 de enero y solo con suscripción activa
- [x] Tarjetas con botón «Canjear» o «Ver más»; en la ficha, el botón se ve deshabilitado hasta la fecha de inicio y los beneficios se recargan al volver a la app
- [x] Revisión de la experiencia (2026-12-29): aviso de inicio unificado junto al botón, vigencia sin repetir el año, paso extra en «Cómo usarlo» para quien no tiene suscripción y «Mostrar contraseña» en `/barista`. En la base de producción el canje abre el 2 de enero a las 00:00 y cierra el 31 a las 23:59 de Santiago
- [x] Suscriptores de Orquesty (2026-12-29): segmento en Klaviyo, tabla `orquesty_subscribers`, `subscription_status()`, función `orquesty-sync` y flujo de n8n cada hora; pruebas SQL en un Postgres local
- [x] Orquesty en producción (2026-12-29): migración aplicada, `orquesty-sync`, `benefit` y `venue` desplegadas, flujo de n8n publicado; los 13 suscriptores vigentes en Shopify quedaron activos en Dripo
- [x] Suscriptores nuevos de Orquesty en menos de un minuto: aviso de orden pagada de Shopify -> `orquesty-sync` (`add`)
- [ ] Enero: reemplazar el flujo temporal por la API o el webhook de Orquesty
- [ ] Confirmar el horario del viernes de Bourbon (se asumió 9:00 a 20:30)
- [x] Contraseñas de barista de Andariego y Bourbon creadas (2026-12-29)
- [ ] Teléfono de Bourbon en dripocoffee.com/barista
- [ ] Teléfono de Andariego en dripocoffee.com/barista con la cámara permitida
- [x] Portadas con el logo de Andariego y Bourbon cargadas en producción (2026-12-29)
- [ ] Canje de prueba en producción y anularlo

## Backlog / ideas

- Receta ligada al café (decidido 2026-11-12, a backlog): tabla `coffee_recipes` (receta curada por café del catálogo, fuente "Tostado Club"), los cafés del mes publicados en el catálogo con su ficha, bloque "Receta de Tostado Club para este café" en el detalle cuando el escaneo coincide, y la IA la recibe como referencia en `suggest-recipe`. Admin para cargar las de cada mes. Material listo para la primera carga: 6 recetas (4 V60, 2 espresso) en https://tostadoclub.com/pages/seleccion-41-noviembre-2026 (Perú Yellow Bourbon · La Pastora; Brasil Natural · Intenzzo) y https://tostadoclub.com/pages/seleccion3-noviembre-2026 (El Loro · La Pastora; Catiope Honey · Asunto). Descartado cargarlas como destacadas: son recetas de un café concreto y envejecen cada mes
- Compartir ficha del café como imagen (stories)
- Importar historial desde Tostado Club (cafés recibidos en la suscripción)
- Ranking de tostadores y orígenes entre usuarios
- Recordatorio de reposo: "tu café tostado el X está listo para filtro"

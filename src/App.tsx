import { Suspense, lazy } from 'react'
import { useEffect, useState } from 'react'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from '@/hooks/useAuth'
import { Layout } from '@/components/Layout'
import { Login } from '@/pages/Login'
import { Inicio } from '@/pages/Inicio'
import { Home } from '@/pages/Home'
import { Scan } from '@/pages/Scan'
import { LogDetail } from '@/pages/LogDetail'
import { EditLog } from '@/pages/EditLog'
// Explorar carga Leaflet: se separa del bundle principal.
const Explore = lazy(() => import('@/pages/Explore').then((m) => ({ default: m.Explore })))
const NewCafe = lazy(() => import('@/pages/NewCafe').then((m) => ({ default: m.NewCafe })))
// Vista previa solo en desarrollo; fuera del bundle de producción.
const Preview = lazy(() => import('@/pages/Preview').then((m) => ({ default: m.Preview })))
const Admin = lazy(() => import('@/pages/Admin').then((m) => ({ default: m.Admin })))
// Pantalla de escritorio con QR; aparte para no sumar `uqr` al bundle del teléfono.
const DesktopGate = lazy(() => import('@/pages/DesktopGate').then((m) => ({ default: m.DesktopGate })))
// Landing pública (sin sesión en `/`): aparte, así quien ya tiene sesión nunca la descarga.
const Landing = lazy(() => import('@/pages/Landing').then((m) => ({ default: m.Landing })))
// Pantalla del barista: aparte (lleva el lector de QR).
const Barista = lazy(() => import('@/pages/Barista').then((m) => ({ default: m.Barista })))
import { Recipes } from '@/pages/Recipes'
import { Profile } from '@/pages/Profile'
import { FeaturedList, FeaturedRecipePage } from '@/pages/FeaturedRecipe'
import { Catalog, PublicCoffeePage } from '@/pages/PublicCoffee'
import { Privacy } from '@/pages/Privacy'
import { Onboarding } from '@/pages/Onboarding'
import { NewPassword } from '@/pages/NewPassword'
import { Join } from '@/pages/Join'
import { Benefits } from '@/pages/Benefits'
import { BenefitDetail } from '@/pages/BenefitDetail'
import { getInviteInfo } from '@/lib/api'
import { Spinner } from '@/components/primitives'
import { Button } from '@/components/ui/button'
import { UpdateBanner } from '@/components/UpdateBanner'
import { useIsDesktop } from '@/hooks/useIsDesktop'
import { displayMode } from '@/lib/analytics'

/** Rutas que funcionan igual en escritorio: fichas compartidas, legales, cuenta y el panel de admin. */
const DESKTOP_OK = [/^\/r\//, /^\/c\//, /^\/privacidad/, /^\/nueva-contrasena/, /^\/unete/, /^\/admin/, /^\/barista/]

function Loading() {
  return (
    <div className="flex min-h-full items-center justify-center">
      <Spinner />
    </div>
  )
}

/** Rutas privadas: exigen sesión y van dentro del Layout con barra inferior. */
function Gate() {
  const { user, profile, loading, profileLoading } = useAuth()
  const location = useLocation()
  if (loading) return <Loading />
  // Sin sesión: en `/` la landing (desde la app instalada, directo al login); en cualquier otra ruta privada, el login.
  if (!user) {
    if (location.pathname === '/' && displayMode() !== 'standalone') {
      return (
        <Suspense fallback={<Loading />}>
          <Landing />
        </Suspense>
      )
    }
    return <Login />
  }
  // Invitado que abrió el enlace pero no creó contraseña (cerró la pestaña): sin ella no podría entrar
  // desde la app instalada ni desde otro teléfono. Los que entran con Google no la necesitan.
  const meta = user.user_metadata ?? {}
  const providers: string[] = user.app_metadata?.providers ?? []
  if (meta.source && !meta.password_set && !providers.includes('google')) return <Navigate to="/nueva-contrasena?type=invite" replace />
  if (profileLoading) return <Loading />
  // Primera vez en la cuenta: walkthrough de 3 pantallas antes de la app (profiles.onboarded_at).
  if (profile && !profile.onboarded_at) return <Onboarding />
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Inicio />} />
        <Route path="logs" element={<Home />} />
        <Route path="scan" element={<Scan />} />
        <Route path="log/:id" element={<LogDetail />} />
        <Route path="log/:id/edit" element={<EditLog />} />
        <Route path="recipes" element={<Recipes />} />
        <Route path="featured" element={<FeaturedList />} />
        <Route path="catalog" element={<Catalog />} />
        <Route path="explore" element={<Suspense fallback={<Loading />}><Explore /></Suspense>} />
        <Route path="explore/new" element={<Suspense fallback={<Loading />}><NewCafe /></Suspense>} />
        <Route path="profile" element={<Profile />} />
        <Route path="beneficios" element={<Benefits />} />
        <Route path="beneficios/:slug" element={<BenefitDetail />} />
        {/* Ruta del primer beneficio (diciembre 2026): quedó en correos y accesos directos. */}
        <Route path="mi-cafe" element={<Navigate to="/beneficios" replace />} />
        <Route path="admin" element={<Suspense fallback={<Loading />}><Admin /></Suspense>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

/**
 * Rutas públicas (fichas compartibles y política de privacidad). Con sesión se muestran dentro del Layout normal;
 * sin sesión, con una barra mínima que invita a abrir Dripo.
 */
function PublicShell() {
  const { user, loading } = useAuth()
  const location = useLocation()
  // Enlace compartido con ?ref= de un usuario con cupo: la barra inferior pasa a ser la invitación.
  const ref = new URLSearchParams(location.search).get('ref')?.slice(0, 10) || null
  const [inviter, setInviter] = useState<string | null>(null)
  useEffect(() => {
    if (!ref || user) return
    getInviteInfo(ref).then((i) => {
      if (i?.has_quota && i.first_name) setInviter(i.first_name)
    })
  }, [ref, user])
  if (loading) return <Loading />
  if (user) return <Layout />
  return (
    <div className="mx-auto flex min-h-full w-full max-w-md flex-col">
      <main className="flex-1 pb-28">
        <Outlet />
      </main>
      <div className="fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(env(safe-area-inset-bottom),12px)]">
        <div className="glass-solid flex w-full max-w-md items-center justify-between gap-3 rounded-[24px] p-2 pl-5">
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-[15px] font-medium leading-tight">{inviter ? `${inviter} te invita a Dripo` : 'Dripo'}</span>
            <span className="text-xs text-muted-foreground">Tu diario de café de especialidad</span>
          </div>
          <Button asChild size="sm" className="shrink-0">
            {inviter ? <Link to={`/unete?ref=${ref}`}>Crear cuenta</Link> : <Link to="/">Abrir Dripo</Link>}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** /entrar: login al que llevan los CTA de la landing. Con sesión, al inicio. */
function LoginRoute() {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  if (user) return <Navigate to="/" replace />
  return <Login />
}

/** /unete: con sesión no tiene sentido; se va al inicio. */
function JoinRoute() {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  if (user) return <Navigate to="/" replace />
  return <Join />
}

function Root() {
  const desktop = useIsDesktop()
  const location = useLocation()
  const { user, loading } = useAuth()
  // Vista previa con datos de ejemplo, solo en desarrollo (npm run dev): /preview?v=...
  if (import.meta.env.DEV && window.location.pathname.startsWith('/preview')) {
    return (
      <Suspense fallback={<Loading />}>
        <Preview />
      </Suspense>
    )
  }
  // En escritorio la app no se usa: se reemplaza por una invitación a abrirla en el teléfono (QR),
  // salvo en las rutas que tienen sentido en un computador.
  // La landing (`/` sin sesión) sí se muestra en escritorio: ahí sus CTA abren un QR hacia el teléfono.
  const landing = location.pathname === '/' && !user
  if (desktop && landing && loading) return <Loading />
  if (desktop && !landing && !DESKTOP_OK.some((r) => r.test(location.pathname))) {
    return (
      <Suspense fallback={<Loading />}>
        <DesktopGate />
      </Suspense>
    )
  }
  return (
    <Routes>
      {/* Destino del enlace de recuperación de contraseña: fuera del Gate y del Layout, con o sin sesión. */}
      <Route path="nueva-contrasena" element={<NewPassword />} />
      {/* Entrada a la beta por invitación (correo -> cuenta o lista de espera). */}
      <Route path="unete" element={<JoinRoute />} />
      <Route path="entrar" element={<LoginRoute />} />
      {/* Canje de beneficios en el local: acceso con la contraseña del local, con o sin sesión de Dripo. */}
      <Route
        path="barista"
        element={
          <Suspense fallback={<Loading />}>
            <Barista />
          </Suspense>
        }
      />
      <Route element={<PublicShell />}>
        <Route path="r/:slug" element={<FeaturedRecipePage />} />
        <Route path="c/:id" element={<PublicCoffeePage />} />
        <Route path="privacidad" element={<Privacy />} />
      </Route>
      <Route path="/*" element={<Gate />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <UpdateBanner />
        <Root />
      </BrowserRouter>
    </AuthProvider>
  )
}

// /barista: pantalla que queda abierta en el teléfono del local. Escanea el QR del beneficio, muestra verde o
// rojo a pantalla completa y canjea solo al tocar "Entregar café". Acceso con la contraseña del local
// (sesión de 30 días en este teléfono). Al barista solo le llega el nombre del cliente.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, LogOut } from 'lucide-react'
import { VenueError, venueCheck, venueConfirm, venueLogin, venueLogout, venueSession, type VenueInfo } from '@/lib/api'
import { track } from '@/lib/analytics'
import { scanReason, type BaristaResult } from '@/lib/benefit'
import { Logo } from '@/components/Brand'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ErrorBox, Field, Spinner } from '@/components/primitives'

const KEY = 'dripo.venue_session'

export type BaristaPhase =
  | { k: 'loading' }
  | { k: 'login' }
  | { k: 'scan' }
  | { k: 'checking' }
  | { k: 'green'; checkId: string; name: string; description: string; confirming?: boolean; error?: string }
  | { k: 'red'; reason: BaristaResult }
  | { k: 'done'; name: string }

const storage = {
  get: () => {
    try {
      return localStorage.getItem(KEY)
    } catch {
      return null
    }
  },
  set: (v: string | null) => {
    try {
      if (v) localStorage.setItem(KEY, v)
      else localStorage.removeItem(KEY)
    } catch {
      // modo privado
    }
  },
}

/** Saca el token de lo que leyó la cámara: la URL del QR de Dripo (…/barista?t=…) o el token suelto. */
export function tokenFrom(text: string): string | null {
  const s = text.trim()
  if (s.startsWith('v1.')) return s
  try {
    return new URL(s).searchParams.get('t')
  } catch {
    return null
  }
}

export function Barista() {
  const [session, setSession] = useState<string | null>(() => storage.get())
  const [venue, setVenue] = useState<VenueInfo | null>(null)
  const [phase, setPhase] = useState<BaristaPhase>({ k: 'loading' })
  const [loginError, setLoginError] = useState<string | null>(null)
  // Token que llegó en la URL (cámara del teléfono): se valida apenas haya sesión.
  const pending = useRef<string | null>(new URLSearchParams(window.location.search).get('t'))

  useEffect(() => {
    // El token no debe quedar en el historial ni en la barra de direcciones.
    if (pending.current) window.history.replaceState(null, '', '/barista')
  }, [])

  const toLogin = useCallback(() => {
    storage.set(null)
    setSession(null)
    setVenue(null)
    setPhase({ k: 'login' })
  }, [])

  const check = useCallback(
    async (s: string, t: string) => {
      setPhase({ k: 'checking' })
      try {
        const r = await venueCheck(s, t)
        track('benefit_scanned', { result: r.result })
        if (r.result === 'ok' && r.check_id) {
          setPhase({ k: 'green', checkId: r.check_id, name: r.name || 'Cliente Tostado Club', description: r.description || '1 café en base a espresso' })
        } else {
          setPhase({ k: 'red', reason: r.result })
        }
      } catch (e) {
        if (e instanceof VenueError && e.code === 'session') return toLogin()
        setPhase({ k: 'red', reason: 'verify_failed' })
      }
    },
    [toLogin],
  )

  // Al abrir: validar la sesión guardada.
  useEffect(() => {
    if (!session) {
      setPhase({ k: 'login' })
      return
    }
    let alive = true
    venueSession(session)
      .then((r) => {
        if (!alive) return
        setVenue(r.venue)
        const t = pending.current
        pending.current = null
        if (t) check(session, t)
        else setPhase({ k: 'scan' })
      })
      .catch((e) => {
        if (!alive) return
        if (e instanceof VenueError && e.code === 'session') toLogin()
        else setPhase({ k: 'scan' }) // sin red: el escaneo mostrará el error
      })
    return () => {
      alive = false
    }
    // Solo al montar o al iniciar sesión.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session])

  // Pantalla siempre encendida mientras está abierta.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }
    const req = () => nav.wakeLock?.request('screen').then((l) => (lock = l)).catch(() => {})
    req()
    const onVisible = () => document.visibilityState === 'visible' && req()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      lock?.release().catch(() => {})
    }
  }, [])

  // "Entregado" vuelve solo al lector.
  useEffect(() => {
    if (phase.k !== 'done') return
    const id = setTimeout(() => setPhase({ k: 'scan' }), 2500)
    return () => clearTimeout(id)
  }, [phase])

  return (
    <BaristaView
      phase={phase}
      venue={venue}
      loginError={loginError}
      onLogin={async (password) => {
        setLoginError(null)
        try {
          const r = await venueLogin(password)
          storage.set(r.session)
          setVenue(r.venue)
          setSession(r.session)
        } catch (e) {
          setLoginError(e instanceof Error ? e.message : 'No pudimos entrar.')
        }
      }}
      onLogout={async () => {
        if (!window.confirm('¿Cerrar la sesión del local en este teléfono?')) return
        if (session) await venueLogout(session).catch(() => {})
        toLogin()
      }}
      onConfirm={async () => {
        if (phase.k !== 'green' || !session || phase.confirming) return
        const current = phase
        setPhase({ ...current, confirming: true, error: undefined })
        try {
          const r = await venueConfirm(session, current.checkId)
          if (r.result === 'ok') {
            track('benefit_redeemed')
            setPhase({ k: 'done', name: current.name })
          } else {
            setPhase({ k: 'red', reason: r.result })
          }
        } catch (e) {
          if (e instanceof VenueError && e.code === 'session') return toLogin()
          // Se puede volver a tocar: confirmar dos veces la misma verificación no crea dos canjes.
          setPhase({ ...current, confirming: false, error: e instanceof Error ? e.message : 'No pudimos registrar la entrega.' })
        }
      }}
      onBack={() => setPhase({ k: 'scan' })}
      reader={phase.k === 'scan' ? <QrReader onText={onScanned} /> : null}
    />
  )

  function onScanned(text: string) {
    const t = tokenFrom(text)
    if (!session) return
    if (!t) {
      track('benefit_scanned', { result: 'invalid_code' })
      setPhase({ k: 'red', reason: 'invalid_code' })
      return
    }
    check(session, t)
  }
}

/** Lector de QR con la cámara trasera. `qr-scanner` se carga aparte (solo en esta pantalla). */
function QrReader({ onText }: { onText: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const cb = useRef(onText)
  cb.current = onText
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let scanner: { start: () => Promise<void>; stop: () => void; destroy: () => void } | null = null
    let done = false
    let alive = true
    import('qr-scanner')
      .then(async ({ default: QrScanner }) => {
        if (!alive || !video.current) return
        const s = new QrScanner(
          video.current,
          (res) => {
            if (done) return
            done = true
            s.stop()
            cb.current(res.data)
          },
          { preferredCamera: 'environment', maxScansPerSecond: 8, returnDetailedScanResult: true },
        )
        scanner = s
        await s.start()
      })
      .catch(() => {
        if (alive) setError('No pudimos abrir la cámara. Revisa que el navegador tenga permiso para usarla.')
      })
    return () => {
      alive = false
      scanner?.stop()
      scanner?.destroy()
    }
  }, [attempt])

  if (error) {
    return (
      <div className="flex flex-col gap-3 p-6">
        <ErrorBox message={error} />
        <Button
          variant="secondary"
          onClick={() => {
            setError(null)
            setAttempt((n) => n + 1)
          }}
        >
          Reintentar
        </Button>
      </div>
    )
  }
  return <video ref={video} muted playsInline className="size-full object-cover" />
}

export function BaristaView({
  phase,
  venue,
  loginError,
  onLogin,
  onLogout,
  onConfirm,
  onBack,
  reader,
}: {
  phase: BaristaPhase
  venue: VenueInfo | null
  loginError: string | null
  onLogin: (password: string) => Promise<void>
  onLogout: () => void
  onConfirm: () => void
  onBack: () => void
  reader: ReactNode
}) {
  if (phase.k === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner />
      </div>
    )
  }
  if (phase.k === 'login') return <LoginPanel error={loginError} onLogin={onLogin} />

  if (phase.k === 'green') {
    return (
      <FullScreen className="bg-success text-success-foreground">
        <p className="text-[44px] font-semibold leading-none tracking-[-0.02em]">CAFÉ GRATIS</p>
        <p className="mt-6 text-[30px] font-medium leading-tight">{phase.name}</p>
        <p className="mt-2 text-lg opacity-90">{phase.description}</p>
        <div className="mt-auto flex w-full flex-col gap-3">
          {phase.error && <p className="rounded-xl bg-black/15 px-4 py-3 text-[15px]">{phase.error} Toca de nuevo.</p>}
          <Button size="lg" className="h-16 bg-white text-lg text-[#111111] hover:bg-white/90" disabled={phase.confirming} onClick={onConfirm}>
            {phase.confirming ? 'Registrando...' : 'Entregar café'}
          </Button>
          <Button variant="ghost" className="text-success-foreground hover:bg-white/10" disabled={phase.confirming} onClick={onBack}>
            Cancelar
          </Button>
        </div>
      </FullScreen>
    )
  }

  if (phase.k === 'red') {
    return (
      <FullScreen className="bg-destructive text-white">
        <p className="text-[44px] font-semibold leading-none tracking-[-0.02em]">NO HAY CAFÉ</p>
        <p className="mt-6 text-[22px] font-medium leading-snug">{scanReason(phase.reason)}</p>
        <div className="mt-auto flex w-full flex-col">
          <Button size="lg" className="h-16 bg-white text-lg text-[#111111] hover:bg-white/90" onClick={onBack}>
            Escanear otro
          </Button>
        </div>
      </FullScreen>
    )
  }

  if (phase.k === 'done') {
    return (
      <FullScreen className="items-center justify-center bg-success text-center text-success-foreground">
        <span className="flex size-20 items-center justify-center rounded-full bg-white/20">
          <Check className="size-11" strokeWidth={2} />
        </span>
        <p className="mt-6 text-[40px] font-semibold leading-none">Entregado</p>
        <p className="mt-3 text-lg opacity-90">{phase.name}</p>
      </FullScreen>
    )
  }

  // Lector (y verificación en curso)
  return (
    <div className="flex min-h-dvh flex-col bg-[#111111] text-white">
      <header className="flex items-center justify-between gap-3 px-5 pt-[max(env(safe-area-inset-top),16px)] pb-3">
        <div className="flex min-w-0 flex-col">
          <span className="text-xs uppercase tracking-[0.12em] text-white/60">Canje Tostado Club</span>
          <span className="truncate text-[17px] font-medium">{venue?.name ?? 'Local'}</span>
        </div>
        <button type="button" onClick={onLogout} className="flex size-10 items-center justify-center rounded-full active:bg-white/10" aria-label="Cerrar sesión del local">
          <LogOut className="size-5" strokeWidth={1.7} />
        </button>
      </header>
      <div className="relative mx-5 aspect-square overflow-hidden rounded-[28px] bg-black">
        {phase.k === 'checking' ? (
          <div className="flex size-full items-center justify-center">
            <Spinner label="Validando..." />
          </div>
        ) : (
          reader
        )}
        <div className="pointer-events-none absolute inset-[14%] rounded-[24px] border-2 border-white/70" />
      </div>
      <p className="px-8 pt-6 text-center text-[17px] leading-snug text-white/85">Apunta la cámara al código que el cliente tiene en Dripo.</p>
      <p className="mt-auto px-8 pb-[max(env(safe-area-inset-bottom),20px)] text-center text-xs text-white/50">Escanear no canjea. El café se descuenta al tocar «Entregar café».</p>
    </div>
  )
}

function FullScreen({ className, children }: { className: string; children: ReactNode }) {
  return (
    <div className={`fixed inset-0 z-50 flex flex-col px-7 pt-[max(env(safe-area-inset-top),40px)] pb-[max(env(safe-area-inset-bottom),24px)] ${className}`} role="status" aria-live="assertive">
      {children}
    </div>
  )
}

function LoginPanel({ error, onLogin }: { error: string | null; onLogin: (password: string) => Promise<void> }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-8 px-6 pt-[max(env(safe-area-inset-top),48px)] pb-8">
      <Logo className="h-7 w-auto self-start" />
      <div className="flex flex-col gap-2">
        <h1 className="text-[30px] font-medium leading-tight tracking-[-0.02em]">Canje Tostado Club</h1>
        <p className="text-[15px] text-muted-foreground">Ingresa la contraseña del local. Este teléfono queda con la sesión abierta por 30 días.</p>
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!password || busy) return
          setBusy(true)
          await onLogin(password)
          setBusy(false)
        }}
      >
        <Field label="Contraseña del local">
          <Input type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </Field>
        <button type="button" aria-pressed={show} className="-mt-1 self-start text-sm font-medium underline underline-offset-4" onClick={() => setShow(!show)}>
          {show ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        </button>
        <ErrorBox message={error} />
        <Button type="submit" disabled={!password || busy}>
          {busy ? 'Entrando...' : 'Entrar'}
        </Button>
      </form>
    </div>
  )
}

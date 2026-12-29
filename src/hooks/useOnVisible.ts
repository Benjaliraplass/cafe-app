import { useEffect, useRef } from 'react'

/** Vuelve a cargar al regresar a la app: en el teléfono puede quedar abierta varios días. */
export function useOnVisible(fn: () => void) {
  const ref = useRef(fn)
  useEffect(() => {
    ref.current = fn
  })
  useEffect(() => {
    const onChange = () => {
      if (document.visibilityState === 'visible') ref.current()
    }
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
}

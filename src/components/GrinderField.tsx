import { Check } from 'lucide-react'
import { matchGrinders, suggestGrinderModels, type GrinderOption } from '@/lib/grinders'
import { Chip } from '@/components/ui/chip'
import { Input } from '@/components/ui/input'
import { Field } from '@/components/primitives'

/**
 * Campo Molino del perfil: texto libre con sugerencias del catálogo (kb_grinders) y aviso de
 * si Dripo reconoce el molino. Solo los reconocidos reciben un ajuste numérico en las recetas.
 */
export function GrinderField({
  value,
  onChange,
  grinders,
}: {
  value: string
  onChange: (v: string) => void
  /** null mientras carga o si el catálogo no está disponible: el campo funciona igual, sin avisos. */
  grinders: GrinderOption[] | null
}) {
  const text = value.trim()
  const recognized = grinders && text ? matchGrinders(text, grinders).grinders : []
  const suggestions = grinders && text ? suggestGrinderModels(text, grinders) : []
  const first = recognized[0]

  return (
    <Field label="Molino">
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="Ej. Comandante C40" autoComplete="off" />
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((m) => (
            <Chip key={m} onClick={() => onChange(m)}>
              {m}
            </Chip>
          ))}
        </div>
      )}
      {first ? (
        <span className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Check className="mt-px size-3.5 shrink-0 text-foreground" aria-hidden />
          <span>
            <span className="font-medium text-foreground">Molino reconocido: {first.name}.</span>{' '}
            {first.scale_kind === 'relativa'
              ? 'No tiene un número de partida que valga para todos, así que la receta te dirá hacia dónde moverte.'
              : Object.keys(first.ranges ?? {}).length > 0
                ? 'Tus recetas mostrarán el ajuste en la escala de este molino.'
                : 'Aún no tenemos su punto de partida verificado, así que la receta describirá la textura de la molienda.'}
            {recognized.length > 1 && ' Si tienes varios, las recetas usan el primero.'}
          </span>
        </span>
      ) : (
        <span className="text-xs text-tertiary">
          {grinders && text && suggestions.length === 0
            ? 'Aún no tenemos la escala de este molino. La receta describirá la textura de la molienda en vez de un número.'
            : 'Marca y modelo. Ej. Comandante C40, Timemore C3, Baratza Encore'}
        </span>
      )}
    </Field>
  )
}

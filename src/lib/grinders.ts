// Catálogo de molinos (kb_grinders). El reconocimiento vive en un archivo puro que comparten
// la Edge Function suggest-recipe y el frontend, para que ambos lados decidan igual.
export { matchGrinders, suggestGrinderModels } from '../../supabase/functions/_shared/grinders.ts'
import type { Grinder } from '../../supabase/functions/_shared/grinders.ts'

/** Lo que el frontend necesita del catálogo: reconocer, sugerir y saber si hay rangos. El texto de la receta lo arma el servidor. */
export type GrinderOption = Pick<Grinder, 'id' | 'name' | 'models' | 'aliases' | 'scale_kind' | 'ranges'>

// Catálogo de molinos (tabla kb_grinders, SPEC §9): reconocer el molino que el usuario escribió
// y armar la referencia de molienda con la escala real de ese molino.
//
// Archivo puro, sin imports ni APIs de Deno: lo usan la Edge Function suggest-recipe y el
// frontend (src/lib/grinders.ts lo reexporta), para que el reconocimiento sea uno solo.
//
// Regla de fondo: el modelo nunca escribe clics, números de dial ni micras. El número sale
// siempre del catálogo (rango con fuente) y el modelo solo elige hacia qué lado del rango partir.

export type GrinderRangeKey = "espresso" | "moka" | "aeropress" | "filtro" | "prensa" | "cold_brew";

export interface Grinder {
  id: string;
  brand: string;
  /** Nombre de la familia que comparte escala, ej. "Timemore Chestnut C5 ESP". */
  name: string;
  /** Modelos que se ofrecen como sugerencia, ej. ["Timemore C5 ESP", "Timemore C5 ESP Pro"]. */
  models: string[];
  /** Formas en que la gente lo escribe, en minúsculas y sin tildes, ej. ["c5 esp"]. */
  aliases: string[];
  kind: "manual" | "electrico" | "integrado";
  /** absoluta: hay un número de partida con fuente. relativa: depende de cada unidad o nadie lo publica; no se da número. */
  scale_kind: "absoluta" | "relativa";
  /**
   * Frase para el usuario. absoluta: cómo se lee la escala ("Se cuenta en clics desde el cero").
   * relativa: por qué no hay número y qué hacer, en minúscula, para ir tras "En tu X: ".
   */
  scale_note: string;
  /** Rango de partida por método, en las unidades del molino. Solo los que tienen fuente. */
  ranges: Partial<Record<GrinderRangeKey, string>>;
  /** null = sin dato. */
  espresso_ok: boolean | null;
  source_kind: "fabricante" | "distribuidor" | "terceros" | null;
}

export type GrindPosition = "fina" | "media" | "gruesa";

/** Minúsculas, sin tildes, todo lo que no es letra o número pasa a un espacio. */
export function normalizeGrinderText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function aliasRegex(alias: string): RegExp | null {
  const tokens = normalizeGrinderText(alias).split(" ").filter(Boolean);
  if (!tokens.length) return null;
  const body = tokens.join(" ?");
  // Si el alias termina en dígito puede seguir una letra (c3 -> c3s) pero no otro dígito (c3 -> c30).
  const tail = /[0-9]$/.test(body) ? "(?![0-9])" : "(?![a-z0-9])";
  return new RegExp(`(?:^| )${body}${tail}`);
}

function bestMatch<T extends Pick<Grinder, "id" | "aliases">>(segment: string, catalog: T[]): T | null {
  let best: { g: T; len: number; at: number } | null = null;
  for (const g of catalog) {
    for (const alias of g.aliases) {
      const re = aliasRegex(alias);
      const m = re ? re.exec(segment) : null;
      if (!m) continue;
      const len = normalizeGrinderText(alias).replace(/ /g, "").length;
      // Gana el alias más largo (c5 esp sobre c5); a igual largo, el que aparece primero.
      if (!best || len > best.len || (len === best.len && m.index < best.at)) best = { g, len, at: m.index };
    }
  }
  return best ? best.g : null;
}

export interface GrinderMatch<T> {
  /** Molinos reconocidos, sin repetir, en el orden en que aparecen. */
  grinders: T[];
  /** El usuario nombró un molino (segmento "molino ...") que no está en el catálogo. */
  unknownNamed: boolean;
}

/**
 * Reconoce molinos en un texto libre: el campo Molino del perfil ("Timemore C5; Hibrew G5") o la
 * línea de equipo que arma el cliente ("molino Timemore C5 ESP Pro; máquina Gaggia Classic; balanza").
 * Si hay segmentos que empiezan con "molino", solo se miran esos: así la máquina con molino
 * integrado no le gana al molino que el usuario declaró.
 */
export function matchGrinders<T extends Pick<Grinder, "id" | "aliases">>(text: string | null | undefined, catalog: T[]): GrinderMatch<T> {
  const segments = (text ?? "")
    .split(/[;,/\n+]|\s+y\s+/i)
    .map(normalizeGrinderText)
    .filter(Boolean);
  const named = segments.filter((s) => /^(molino|molinillo|moledor)( |$)/.test(s));
  const pool = named.length ? named : segments;
  const grinders: T[] = [];
  let missed = false;
  for (const seg of pool) {
    // Un molino modificado ("C3 modificado a 30 clics") ya no sigue la escala de fábrica.
    const g = /modific/.test(seg) ? null : bestMatch(seg, catalog);
    if (!g) {
      missed = true;
      continue;
    }
    if (!grinders.some((x) => x.id === g.id)) grinders.push(g);
  }
  return { grinders, unknownNamed: named.length > 0 && missed && grinders.length === 0 };
}

/** Modelos del catálogo que calzan con lo que el usuario va escribiendo (cada palabra como prefijo). */
export function suggestGrinderModels(text: string, catalog: Pick<Grinder, "models">[], limit = 4): string[] {
  const q = normalizeGrinderText(text).split(" ").filter(Boolean);
  if (!q.length || q.join("").length < 2) return [];
  const out: string[] = [];
  for (const g of catalog) {
    for (const model of g.models) {
      const words = normalizeGrinderText(model).split(" ");
      if (q.every((t) => words.some((w) => w.startsWith(t))) && normalizeGrinderText(model) !== q.join(" ")) out.push(model);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/** Qué rango del molino corresponde a la familia de método y al dripper pedido. */
export function grinderRangeKey(family: string, dripper: string): GrinderRangeKey {
  const d = normalizeGrinderText(dripper);
  if (/moka/.test(d)) return "moka";
  if (family === "espresso") return "espresso";
  if (/cold/.test(d)) return "cold_brew";
  if (/aeropress/.test(d)) return "aeropress";
  if (/prensa|french/.test(d)) return "prensa";
  return "filtro";
}

const RANGE_LABEL: Record<GrinderRangeKey, string> = {
  espresso: "espresso",
  moka: "moka",
  aeropress: "Aeropress",
  filtro: "filtro",
  prensa: "prensa francesa",
  cold_brew: "cold brew",
};

const POSITION_TEXT: Record<GrindPosition, string> = {
  fina: "Para esta receta parte en la zona fina de ese rango.",
  media: "Para esta receta parte en el centro de ese rango.",
  gruesa: "Para esta receta parte en la zona gruesa de ese rango.",
};

// Cuando la fuente da un solo punto ("alrededor de 100 clics") en vez de un rango.
const POINT_TEXT: Record<GrindPosition, string> = {
  fina: "Para esta receta parte un poco más fino que ese punto.",
  media: "Para esta receta parte en ese punto.",
  gruesa: "Para esta receta parte un poco más grueso que ese punto.",
};

/**
 * Quita de la referencia del modelo cualquier frase con un ajuste numérico de molino
 * (clics, micras, número de dial). El modelo tiene prohibido darlos; esto es el seguro.
 */
export function stripGrinderNumbers(reference: string | null | undefined): string {
  const sentences = (reference ?? "").split(/(?<=[.;])\s+/).map((s) => s.trim()).filter(Boolean);
  // Número suelto ("22", "1.5.0", "6 a 7"); no cuenta el de un nombre como V60 o C40.
  const numeric = /(^|[^a-z0-9])\d+([.,]\d+)*(?![a-z0-9])/i;
  const scale = /(clic|click|micra|micron|µm|dial|vuelta|rotaci|numero|número|ajuste|posici|nivel|escala|setting)/i;
  const brand = /(timemore|comandante|1zpresso|kingrinder|baratza|fellow|eureka|niche|mazzer|hario|df\d\d)/i;
  return sentences.filter((s) => !(numeric.test(s) && scale.test(s)) && !brand.test(s)).join(" ");
}

/**
 * Detecta un ajuste absoluto de molino ("22 clics", "800 micras") en un texto libre. "2 clics más fino"
 * es relativo y no cuenta. Sirve para vigilar en el log si el modelo se salta la regla en pasos o ajustes.
 */
export function hasAbsoluteGrinderSetting(text: string | null | undefined): boolean {
  return /(^|[^a-z0-9])\d+([.,]\d+)?\s*(clics?|clicks?|micras|micrones|µm)\b(?!\s+(m[aá]s|menos))/i.test(text ?? "");
}

/**
 * Nombre con que se le habla al usuario: el modelo del catálogo que calza con lo que escribió
 * ("Timemore C5 ESP Pro") o, si no se distingue, el de la familia ("Timemore Chestnut C5 ESP").
 */
export function grinderDisplayName(g: Pick<Grinder, "name" | "brand" | "models">, userText: string | null | undefined): string {
  const typed = new Set(normalizeGrinderText(userText ?? "").split(" "));
  const brand = new Set(normalizeGrinderText(g.brand).split(" "));
  let best: { model: string; n: number } | null = null;
  for (const model of g.models) {
    const tokens = normalizeGrinderText(model).split(" ");
    const own = tokens.filter((t) => !brand.has(t));
    // Todo lo que distingue al modelo debe estar escrito; la marca suma pero no es obligatoria.
    if (!own.length || !own.every((t) => typed.has(t))) continue;
    const n = tokens.filter((t) => typed.has(t)).length;
    if (!best || n > best.n) best = { model, n };
  }
  return best ? best.model : g.name;
}

function withPeriod(s: string): string {
  const t = s.trim();
  return !t || /[.!?]$/.test(t) ? t : `${t}.`;
}

/**
 * Referencia de molienda final: la textura que describió el modelo más el ajuste del molino
 * reconocido, tomado del catálogo. Sin molino reconocido queda solo la textura.
 */
export function composeGrindReference(opts: {
  texture: string | null | undefined;
  grinder: Grinder | null;
  unknownNamed: boolean;
  rangeKey: GrinderRangeKey;
  position: GrindPosition | null | undefined;
  /** Lo que el usuario escribió, para nombrar su modelo exacto. */
  userText?: string | null;
}): string | null {
  const parts = [withPeriod(stripGrinderNumbers(opts.texture))].filter(Boolean);
  const g = opts.grinder ? { ...opts.grinder, name: grinderDisplayName(opts.grinder, opts.userText) } : null;
  if (g) {
    const range = g.scale_kind === "absoluta" ? g.ranges[opts.rangeKey] : undefined;
    if (range) {
      const isPoint = /^alrededor de /.test(range);
      const what = isPoint ? "punto de partida" : "rango de partida";
      const origin = g.source_kind === "fabricante" ? `${what} del fabricante` : `${what} de referencia`;
      parts.push(withPeriod(`En tu ${g.name}: ${range}, ${origin} para ${RANGE_LABEL[opts.rangeKey]}`));
      parts.push((isPoint ? POINT_TEXT : POSITION_TEXT)[opts.position ?? "media"]);
      parts.push(withPeriod(g.scale_note));
    } else if (opts.rangeKey === "espresso" && g.espresso_ok === false) {
      parts.push(`Tu ${g.name} no está pensado para espresso: muele lo más fino que permita y ajusta por el tiempo del shot.`);
    } else if (g.scale_kind === "relativa") {
      parts.push(withPeriod(`En tu ${g.name}: ${g.scale_note}`));
    } else {
      parts.push(`Aún no tenemos un rango verificado de tu ${g.name} para ${RANGE_LABEL[opts.rangeKey]}; guíate por la textura.`);
    }
  } else if (opts.unknownNamed) {
    parts.push("Aún no tenemos la escala de tu molino en Dripo; guíate por la textura.");
  }
  return parts.join(" ") || null;
}

/** Bloque para el prompt: qué molino es y qué puede asumir el modelo. Nunca le pide un número. */
export function grinderPromptBlock(g: Grinder | null, unknownNamed: boolean, rangeKey: GrinderRangeKey): string | null {
  if (!g) {
    return unknownNamed ? "Molino del usuario: no está en el catálogo de Dripo; no conocemos su escala ni si sirve para espresso." : null;
  }
  const tipo = g.kind === "manual" ? "manual" : g.kind === "integrado" ? "integrado en la máquina" : "eléctrico";
  const lines = [`Molino reconocido (catálogo de Dripo): ${g.name}, ${tipo}.`];
  if (g.espresso_ok !== null) lines.push(`Apto para espresso: ${g.espresso_ok ? "sí" : "no"}.`);
  const range = g.scale_kind === "absoluta" ? g.ranges[rangeKey] : undefined;
  lines.push(
    range
      ? `La app mostrará su ajuste de partida para ${RANGE_LABEL[rangeKey]} (${range}). Tú solo eliges grind_position: si partir hacia lo fino, al centro o hacia lo grueso de ese ajuste según el café, la dosis y el método.`
      : `La app no mostrará un número de este molino para ${RANGE_LABEL[rangeKey]}. Deja grind_position en null.`,
  );
  return lines.join(" ");
}

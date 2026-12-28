// Pruebas del reconocimiento de molinos y de la referencia de molienda (_shared/grinders.ts).
// Correr: node --experimental-strip-types --no-warnings supabase/tests/grinders_test.ts
import assert from "node:assert/strict";
import {
  composeGrindReference,
  grinderDisplayName,
  grinderPromptBlock,
  grinderRangeKey,
  hasAbsoluteGrinderSetting,
  matchGrinders,
  stripGrinderNumbers,
  suggestGrinderModels,
  type Grinder,
} from "../functions/_shared/grinders.ts";

const base = { kind: "manual", scale_kind: "absoluta", scale_note: "Se cuenta en clics desde el cero.", espresso_ok: null, source_kind: "fabricante" } as const;
const catalog: Grinder[] = [
  { ...base, id: "c3", brand: "Timemore", name: "Timemore Chestnut C3", models: ["Timemore C3", "Timemore C3S Pro"], aliases: ["c3"], ranges: { espresso: "7 a 8 clics", filtro: "13 a 16 clics" }, espresso_ok: false },
  { ...base, id: "c5", brand: "Timemore", name: "Timemore Chestnut C5", models: ["Timemore C5", "Timemore C5 Pro"], aliases: ["c5"], ranges: { filtro: "10 a 14 clics" }, source_kind: "distribuidor" },
  { ...base, id: "c5-esp", brand: "Timemore", name: "Timemore Chestnut C5 ESP", models: ["Timemore C5 ESP", "Timemore C5 ESP Pro"], aliases: ["c5 esp"], ranges: { filtro: "1.5.0 a 2.0.0" } },
  { ...base, id: "k6", brand: "KINGrinder", name: "KINGrinder K6", models: ["KINGrinder K6"], aliases: ["k6"], ranges: { filtro: "alrededor de 100 clics" } },
  { ...base, id: "ode", brand: "Fellow", name: "Fellow Ode Gen 2", models: ["Fellow Ode Gen 2"], aliases: ["ode gen 2"], kind: "electrico", ranges: { filtro: "4 a 8" }, espresso_ok: false },
  { ...base, id: "eureka", brand: "Eureka", name: "Eureka Mignon", models: ["Eureka Mignon Specialita"], aliases: ["eureka", "specialita"], kind: "electrico", scale_kind: "relativa", scale_note: "la perilla es continua; muévete de a poco", ranges: {} },
  { ...base, id: "bbe", brand: "Breville / Sage", name: "Breville Barista Express", models: ["Breville Barista Express", "Sage Barista Express"], aliases: ["barista express"], kind: "integrado", ranges: { espresso: "alrededor de 5" } },
];
const ids = (t: string) => matchGrinders(t, catalog).grinders.map((g) => g.id);

// El caso del feedback: C5 ESP Pro no es un C5 ni un C3.
assert.deepEqual(ids("Timemore C5 ESP Pro"), ["c5-esp"]);
assert.deepEqual(ids("timemore c5esp"), ["c5-esp"]);
assert.deepEqual(ids("chesnut c5 pro"), ["c5"]);
assert.deepEqual(ids("Timemore Cheznut C3S Pro"), ["c3"]);
assert.deepEqual(ids("c3 timemore"), ["c3"]);
// Un dígito de más es otro modelo; la marca sola no basta.
assert.deepEqual(ids("molino X C30"), []);
assert.deepEqual(ids("Timemore"), []);
assert.deepEqual(ids("kingrinder"), []);
// Varios molinos en el campo del perfil, en orden.
assert.deepEqual(ids("timemore c5; timemore c3s; kingrinder k6"), ["c5", "c3", "k6"]);
// Si el usuario declaró un molino, la máquina con molino integrado no le gana.
assert.deepEqual(ids("molino Timemore C3; máquina Breville Barista Express"), ["c3"]);
assert.deepEqual(ids("máquina Breville Barista Express; balanza"), ["bbe"]);
const unknown = matchGrinders("molino Thorben; máquina Breville Barista Express", catalog);
assert.deepEqual(unknown.grinders, []);
assert.equal(unknown.unknownNamed, true);
assert.equal(matchGrinders("balanza, hervidor Fellow Stagg", catalog).unknownNamed, false);
// Molino modificado: ya no sigue la escala de fábrica.
assert.deepEqual(ids("molino timemore c3s pro modificada a 30click"), []);

// Rango según método.
assert.equal(grinderRangeKey("conico", "V60"), "filtro");
assert.equal(grinderRangeKey("flat", "Kalita Wave"), "filtro");
assert.equal(grinderRangeKey("inmersion", "Aeropress"), "aeropress");
assert.equal(grinderRangeKey("inmersion", "Prensa francesa"), "prensa");
assert.equal(grinderRangeKey("inmersion", "Clever"), "filtro");
assert.equal(grinderRangeKey("espresso", "Espresso"), "espresso");
assert.equal(grinderRangeKey("espresso", "Moka"), "moka");

// El modelo no puede colar números de molino: se le quitan.
assert.equal(
  stripGrinderNumbers("Timemore C5 ESP Pro: alrededor de 22 clics desde cerrado. Textura similar a sal de mesa fina."),
  "Textura similar a sal de mesa fina.",
);
assert.equal(stripGrinderNumbers("Ajuste de partida alrededor de 6 a 7 en el dial. Parecida a azúcar granulada."), "Parecida a azúcar granulada.");
assert.equal(stripGrinderNumbers("Un punto más gruesa que para V60, como sal gruesa."), "Un punto más gruesa que para V60, como sal gruesa.");

assert.equal(hasAbsoluteGrinderSetting("Muele 15 g a 22 clics"), true);
assert.equal(hasAbsoluteGrinderSetting("Afina 2 clics más"), false);
assert.equal(hasAbsoluteGrinderSetting("Vierte 60 g en círculos sobre el V60"), false);

const ref = (equipment: string, family: string, dripper: string, position: "fina" | "media" | "gruesa" | null = "media") => {
  const m = matchGrinders(equipment, catalog);
  return composeGrindReference({ texture: "Sal de mesa fina. En el molino usa 22 clics", grinder: m.grinders[0] ?? null, unknownNamed: m.unknownNamed, rangeKey: grinderRangeKey(family, dripper), position, userText: equipment });
};
// Reconocido con rango: número del catálogo, nombre del modelo que escribió el usuario, nunca los 22 clics.
const c5 = ref("molino Timemore C5 ESP Pro", "conico", "V60")!;
assert.match(c5, /^Sal de mesa fina\. En tu Timemore C5 ESP Pro: 1\.5\.0 a 2\.0\.0, rango de partida del fabricante para filtro\. Para esta receta parte en el centro de ese rango\./);
assert.doesNotMatch(c5, /22/);
assert.match(ref("molino timemore c5 pro", "conico", "V60", "fina")!, /En tu Timemore C5 Pro: 10 a 14 clics, rango de partida de referencia para filtro\. Para esta receta parte en la zona fina/);
// Fuente con un solo punto.
assert.match(ref("molino kingrinder k6", "flat", "Orea", "gruesa")!, /alrededor de 100 clics, punto de partida del fabricante para filtro\. Para esta receta parte un poco más grueso que ese punto\./);
// Sin rango para el método, escala relativa, no apto para espresso, no reconocido, sin molino.
assert.match(ref("molino timemore c5 esp", "espresso", "Espresso")!, /Aún no tenemos un rango verificado de tu Timemore C5 ESP para espresso/);
assert.match(ref("molino eureka specialita", "espresso", "Espresso")!, /En tu Eureka Mignon: la perilla es continua; muévete de a poco\.$/);
assert.match(ref("molino Fellow Ode Gen 2", "espresso", "Espresso")!, /no está pensado para espresso/);
assert.match(ref("molino Thorben", "conico", "V60")!, /^Sal de mesa fina\. Aún no tenemos la escala de tu molino en Dripo/);
assert.equal(ref("balanza con timer", "conico", "V60"), "Sal de mesa fina.");
for (const r of [ref("molino eureka", "conico", "V60"), ref("molino Thorben", "conico", "V60"), ref("", "conico", "V60")]) assert.doesNotMatch(r ?? "", /\d/);

assert.equal(grinderDisplayName(catalog[6], "máquina Sage Barista Express"), "Sage Barista Express");
assert.equal(grinderDisplayName(catalog[0], "c3"), "Timemore C3");

// Bloque para el prompt: nombra el molino y nunca pide un número.
assert.match(grinderPromptBlock(catalog[0], false, "espresso")!, /Apto para espresso: no\./);
assert.match(grinderPromptBlock(catalog[5], false, "espresso")!, /grind_position en null/);
assert.match(grinderPromptBlock(null, true, "filtro")!, /no está en el catálogo/);
assert.equal(grinderPromptBlock(null, false, "filtro"), null);

// Sugerencias de Perfil mientras se escribe.
assert.deepEqual(suggestGrinderModels("time c5", catalog), ["Timemore C5", "Timemore C5 Pro", "Timemore C5 ESP", "Timemore C5 ESP Pro"]);
assert.deepEqual(suggestGrinderModels("Timemore C5 ESP Pro", catalog), []);
assert.deepEqual(suggestGrinderModels("c", catalog), []);

console.log("grinders_test: ok");

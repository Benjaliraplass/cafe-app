// Cliente mínimo de la API de Ventipay (solo lectura). Secret: VENTIPAY_API_KEY.
//
// Lo que sabemos de la API real (consulta del 2026-12-09, ver SPEC §5 `benefit`):
// - status de suscripción: active, past_due, unpaid, suspended, canceled, incomplete (trialing no se usa).
//   Una impaga queda en past_due/unpaid; ninguna suscripción `active` tenía notas de venta abiertas.
// - La suscripción no trae el correo: hay que pedir `expand[]=customer` o buscar en /customers.
// - /customers?email= es coincidencia exacta y no distingue mayúsculas.
// - Paginación por cursor: limit (máx. 100), starting_after, has_more, next_cursor.

import { normalizeEmail } from "./http.ts";

const BASE = "https://api.ventipay.com/v1";

export interface SubscriberRow {
  email: string;
  status: string; // estado de Ventipay o 'none'
  customer_id: string | null;
  subscription_id: string | null;
  first_name: string | null;
  last_name: string | null;
}

// Orden para elegir el estado de un correo con varias suscripciones: basta una activa.
const RANK = ["active", "past_due", "unpaid", "suspended", "incomplete", "trialing", "canceled"];
const rank = (s: string) => {
  const i = RANK.indexOf(s);
  return i === -1 ? RANK.length : i;
};

type Json = Record<string, unknown>;

export function ventipayKey(): string | null {
  return Deno.env.get("VENTIPAY_API_KEY") ?? null;
}

async function vget(key: string, path: string, params: Record<string, string | undefined>, timeoutMs = 10000): Promise<Json> {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.append(k, v);
  let lastErr = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(timeoutMs) });
      if (res.status === 429 || res.status >= 500) {
        lastErr = `HTTP ${res.status}`;
        await new Promise((r) => setTimeout(r, 600 * 2 ** attempt));
        continue;
      }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Ventipay ${path} HTTP ${res.status}: ${JSON.stringify(body).slice(0, 200)}`);
      return body as Json;
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      if (lastErr.startsWith("Ventipay ")) throw e;
    }
  }
  throw new Error(`Ventipay ${path}: ${lastErr}`);
}

function rowFrom(email: string, sub: Json | null, customer: Json | null): SubscriberRow {
  return {
    email,
    status: (sub?.status as string) ?? "none",
    customer_id: (customer?.id as string) ?? (sub?.customer_id as string) ?? null,
    subscription_id: (sub?.id as string) ?? null,
    first_name: ((customer?.first_name as string) ?? "").trim() || null,
    last_name: ((customer?.last_name as string) ?? "").trim() || null,
  };
}

/**
 * Todas las suscripciones activas con su cliente, agrupadas por correo normalizado.
 * Pide `status[]=active`; igual filtra en el cliente por si el filtro no se aplicara.
 */
export async function listActiveSubscribers(key: string): Promise<{ rows: Map<string, SubscriberRow>; pages: number; ignored: number }> {
  const rows = new Map<string, SubscriberRow>();
  let after: string | undefined;
  let pages = 0;
  let ignored = 0;
  for (;;) {
    const body = await vget(key, "/subscriptions", { limit: "100", "status[]": "active", "expand[]": "customer", starting_after: after }, 20000);
    pages++;
    const data = (body.data as Json[]) ?? [];
    for (const s of data) {
      if (s.status !== "active") {
        ignored++;
        continue;
      }
      const customer = (s.customer && typeof s.customer === "object" ? s.customer : null) as Json | null;
      const email = normalizeEmail(customer?.email as string);
      if (!email) continue;
      if (!rows.has(email)) rows.set(email, rowFrom(email, s, customer));
    }
    if (!body.has_more || data.length === 0) break;
    after = (body.next_cursor as string) ?? (data[data.length - 1].id as string);
    if (pages > 400) throw new Error("Ventipay: demasiadas páginas");
    await new Promise((r) => setTimeout(r, 80));
  }
  return { rows, pages, ignored };
}

/** Consulta en vivo de un correo: cliente(s) y sus suscripciones. status 'none' si no hay cliente o suscripción. */
export async function lookupEmail(key: string, rawEmail: string): Promise<SubscriberRow> {
  const email = normalizeEmail(rawEmail);
  const customers = ((await vget(key, "/customers", { email, limit: "10" }, 8000)).data as Json[]) ?? [];
  let best: SubscriberRow | null = null;
  for (const c of customers) {
    if (normalizeEmail(c.email as string) !== email) continue;
    const subs = ((await vget(key, "/subscriptions", { customer_id: c.id as string, limit: "100" }, 8000)).data as Json[]) ?? [];
    for (const s of subs) {
      const row = rowFrom(email, s, c);
      if (!best || rank(row.status) < rank(best.status)) best = row;
    }
    if (!best) best = rowFrom(email, null, c);
  }
  return best ?? rowFrom(email, null, null);
}

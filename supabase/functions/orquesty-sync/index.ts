// orquesty-sync: recibe la lista completa de suscriptores activos de Orquesty para que tengan beneficios.
// Solución temporal (2026-12-29) hasta conectar la API o el webhook de Orquesty.
//
// La llama n8n cada hora ("[Prod] Dripo <- Klaviyo · Suscriptores Orquesty") con los perfiles del segmento de
// Klaviyo "Dripo · Suscriptores Orquesty (últimos 35 días)". Shopify copia los pedidos a Klaviyo.
//
// También recibe al momento cada orden pagada: el flujo "[Prod] Eclectic <> Orquesty · Bienvenida" manda
// { add: [correo] } apenas Shopify avisa el pago. Solo agrega; quién deja de estar activo lo decide la lista completa.
//
// Auth: header `x-sync-key` igual al secret SYNC_KEY (el mismo de sync-allowlist).
// Body: { emails: string[] } (la lista completa, hasta 10.000) o { add: string[] } (solo agrega). Idempotente.
// Respuesta: { ok: true, data: { received, valid, active, demoted, allowlist_added } } (con add: added, allowlist_added) | { ok: false, error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok");
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);
  const syncKey = Deno.env.get("SYNC_KEY");
  if (!syncKey || req.headers.get("x-sync-key") !== syncKey) return json({ ok: false, error: "No autorizado" }, 401);

  let body: { emails?: unknown; add?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Body inválido" }, 400);
  }
  const direct = Array.isArray(body?.add);
  const list = direct ? body.add : body?.emails;
  if (!Array.isArray(list)) return json({ ok: false, error: "Falta emails" }, 400);
  if (list.length > 10000) return json({ ok: false, error: "Máximo 10.000 correos por llamada" }, 400);
  const emails = new Set<string>();
  for (const e of list) {
    if (typeof e !== "string") continue;
    const email = e.trim().toLowerCase();
    if (EMAIL_RE.test(email) && email.length <= 254) emails.add(email);
  }

  if (direct && emails.size === 0) return json({ ok: false, error: "Sin correos válidos" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({ ok: false, error: "Función sin configurar" }, 500);
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const { data, error } = await admin.rpc(direct ? "orquesty_add" : "orquesty_apply", { p_emails: [...emails] });
  if (error) {
    console.error("orquesty-sync", error.message);
    return json({ ok: false, error: "No pudimos guardar los suscriptores." }, 500);
  }
  const result = { received: list.length, valid: emails.size, ...data };
  console.log(direct ? "orquesty-sync ok (aviso directo)" : "orquesty-sync ok", JSON.stringify(result));
  return json({ ok: true, data: result });
});

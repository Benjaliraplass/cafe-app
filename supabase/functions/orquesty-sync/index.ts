// orquesty-sync: guarda los pedidos de suscripción de Orquesty para que esos suscriptores tengan beneficios.
// Solución temporal (2026-12-29) hasta conectar la API o el webhook de Orquesty.
//
// La llama n8n cada hora ("[Prod] Dripo <- Klaviyo · Suscriptores Orquesty") con los eventos de Klaviyo
// "Placed Order" y "Cancelled Order" de los últimos días; Shopify copia los pedidos a Klaviyo.
// El filtro vive aquí: solo pedidos con etiqueta ORQUESTY y un producto de suscripción.
//
// Auth: header `x-sync-key` igual al secret SYNC_KEY (el mismo de sync-allowlist).
// Body: { events: OrderEvent[] } (hasta 5.000 por llamada). Idempotente.
// Respuesta: { ok: true, data: { received, matched, orders, allowlist_added, active } } | { ok: false, error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { type OrderEvent, toOrders } from "./orders.ts";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok");
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);
  const syncKey = Deno.env.get("SYNC_KEY");
  if (!syncKey || req.headers.get("x-sync-key") !== syncKey) return json({ ok: false, error: "No autorizado" }, 401);

  let body: { events?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Body inválido" }, 400);
  }
  if (!Array.isArray(body?.events)) return json({ ok: false, error: "Falta events" }, 400);
  if (body.events.length > 5000) return json({ ok: false, error: "Máximo 5.000 eventos por llamada" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return json({ ok: false, error: "Función sin configurar" }, 500);
  const admin = createClient(url, key, { auth: { persistSession: false } });

  const orders = toOrders(body.events as OrderEvent[]);
  const { data, error } = await admin.rpc("orquesty_apply", { p_orders: orders });
  if (error) {
    console.error("orquesty-sync", error.message);
    return json({ ok: false, error: "No pudimos guardar los pedidos." }, 500);
  }
  const result = { received: body.events.length, matched: orders.length, ...data };
  console.log("orquesty-sync ok", JSON.stringify(result));
  return json({ ok: true, data: result });
});

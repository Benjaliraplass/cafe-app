// ventipay-sync: copia las suscripciones activas de Ventipay a ventipay_subscribers y abre la puerta de
// entrada a Dripo (allowlist, source 'ventipay', sin borrar lo que ya existe).
//
// La llama pg_cron cada 3 horas con el header x-sync-key (secreto en Vault, ver migración
// 20261209120100_ventipay_sync_cron.sql) o un admin desde Admin -> Canjes ("Sincronizar ahora").
// Respuesta: { ok: true, data: { active, upserted, demoted, allowlist_added, pages, ms } }
//
// Quien deja de estar activo queda como 'stale' (no pasa). Si la lista que llega trae menos de la mitad
// de los activos que había, no se degrada a nadie: probablemente la API respondió a medias.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json } from "../_shared/http.ts";
import { listActiveSubscribers, ventipayKey } from "../_shared/ventipay.ts";

async function authorized(req: Request, admin: SupabaseClient): Promise<boolean> {
  const syncKey = req.headers.get("x-sync-key");
  if (syncKey) {
    const { data } = await admin.rpc("ventipay_sync_key");
    return typeof data === "string" && data.length > 0 && data === syncKey;
  }
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return false;
  const { data } = await admin.auth.getUser(jwt);
  if (!data?.user) return false;
  const { data: prof } = await admin.from("profiles").select("role").eq("id", data.user.id).maybeSingle();
  return prof?.role === "admin";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const key = ventipayKey();
  if (!url || !serviceKey) return json({ ok: false, error: "Función sin configurar" }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  if (!(await authorized(req, admin))) return json({ ok: false, error: "No autorizado" }, 401);
  if (!key) return json({ ok: false, error: "Falta el secret VENTIPAY_API_KEY" }, 500);

  const t0 = Date.now();
  const runStart = new Date().toISOString();

  let fetched;
  try {
    fetched = await listActiveSubscribers(key);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("ventipay-sync: lectura falló", msg);
    return json({ ok: false, error: "No pudimos leer Ventipay. Intenta de nuevo más tarde." }, 502);
  }
  const rows = [...fetched.rows.values()];
  if (fetched.ignored > 0) console.warn(`ventipay-sync: ${fetched.ignored} suscripciones no activas llegaron con el filtro status[]=active`);

  // Activos que había antes (para la protección contra respuestas a medias)
  const { count: prevActive } = await admin
    .from("ventipay_subscribers")
    .select("email", { count: "exact", head: true })
    .eq("status", "active");

  let upserted = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500).map((r) => ({ ...r, source: "sync", synced_at: runStart }));
    const { error } = await admin.from("ventipay_subscribers").upsert(batch, { onConflict: "email" });
    if (error) {
      console.error("ventipay-sync: upsert", error.message);
      return json({ ok: false, error: "No pudimos guardar los suscriptores." }, 500);
    }
    upserted += batch.length;
  }

  let demoted = 0;
  if (rows.length >= Math.floor((prevActive ?? 0) * 0.5)) {
    const { data, error } = await admin
      .from("ventipay_subscribers")
      .update({ status: "stale" })
      .eq("status", "active")
      .lt("synced_at", runStart)
      .select("email");
    if (error) console.error("ventipay-sync: degradar", error.message);
    demoted = data?.length ?? 0;
  } else {
    console.warn(`ventipay-sync: llegaron ${rows.length} activos y había ${prevActive}; no se degrada a nadie`);
  }

  // Allowlist: todo suscriptor activo puede crear su cuenta. ignoreDuplicates no toca filas existentes.
  const { count: before } = await admin.from("allowlist").select("email", { count: "exact", head: true });
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500).map((r) => ({ email: r.email, source: "ventipay" }));
    const { error } = await admin.from("allowlist").upsert(batch, { onConflict: "email", ignoreDuplicates: true });
    if (error) console.error("ventipay-sync: allowlist", error.message);
  }
  const { count: after } = await admin.from("allowlist").select("email", { count: "exact", head: true });

  const result = {
    active: rows.length,
    upserted,
    demoted,
    allowlist_added: (after ?? 0) - (before ?? 0),
    pages: fetched.pages,
    ms: Date.now() - t0,
  };
  console.log("ventipay-sync ok", JSON.stringify(result));
  return json({ ok: true, data: result });
});

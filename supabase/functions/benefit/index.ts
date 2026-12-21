// benefit: estado de "Mi café" para el usuario con sesión y token del QR cuando está disponible.
//
// Body: { benefit_id?: string }   (sin id: el beneficio activo más antiguo)
// Respuesta: { ok: true, data: BenefitStatus } | { ok: false, error }
//   state: available | redeemed | not_today | unavailable | no_subscription | inactive_subscription
//   El QR (qr_url + expires_at) solo viene con available. El correo solo viene con no_subscription
//   (para el mensaje "No encontramos una suscripción con el correo ...").
//
// El cliente nunca decide el resultado: lo calcula benefit_evaluate() en la base con la hora de Santiago.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json, normalizeEmail, siteOrigin } from "../_shared/http.ts";
import { ensureSubscriber, signQrToken } from "../_shared/benefit.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ ok: false, error: "Función sin configurar" }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await admin.auth.getUser(jwt);
  const user = auth?.user;
  if (!user?.email) return json({ ok: false, error: "Inicia sesión para ver tu café." }, 401);

  let body: { benefit_id?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    // body vacío
  }

  let q = admin.from("benefits").select("id, name, description, active, weekdays, occurrences, starts_on, ends_on");
  q = typeof body.benefit_id === "string" ? q.eq("id", body.benefit_id) : q.eq("active", true).order("created_at");
  const { data: benefits, error: bErr } = await q.limit(1);
  if (bErr) {
    console.error("benefit: benefits", bErr.message);
    return json({ ok: false, error: "No pudimos cargar tu café. Intenta de nuevo." }, 500);
  }
  const benefit = benefits?.[0];
  if (!benefit) return json({ ok: true, data: { state: "unavailable", benefit: null, venues: [] } });

  const email = normalizeEmail(user.email);
  const sub = await ensureSubscriber(admin, email);
  if (sub.verifyFailed && sub.status !== "active") {
    return json({ ok: false, error: "No pudimos verificar tu suscripción. Intenta de nuevo en un momento." }, 503);
  }

  const { data: evals, error: eErr } = await admin.rpc("benefit_evaluate", { p_user: user.id, p_benefit: benefit.id });
  const ev = Array.isArray(evals) ? evals[0] : evals;
  if (eErr || !ev) {
    console.error("benefit: evaluate", eErr?.message);
    return json({ ok: false, error: "No pudimos cargar tu café. Intenta de nuevo." }, 500);
  }

  const { data: venueRows } = await admin
    .from("benefit_venues")
    .select("partner_venues!inner(name, address, active)")
    .eq("benefit_id", benefit.id);
  const venues = (venueRows ?? [])
    .map((r) => (r as unknown as { partner_venues: { name: string; address: string | null; active: boolean } }).partner_venues)
    .filter((v) => v?.active)
    .map((v) => ({ name: v.name, address: v.address }));

  let qr: { qr_url: string; expires_at: number } | null = null;
  if (ev.state === "available") {
    const { token, expiresAt } = await signQrToken(user.id, benefit.id);
    qr = { qr_url: `${siteOrigin(req)}/barista?t=${encodeURIComponent(token)}`, expires_at: expiresAt };
  }

  return json({
    ok: true,
    data: {
      state: ev.state,
      period: ev.period,
      today: ev.today,
      next_date: ev.next_date,
      redeemed_at: ev.redeemed_at,
      email: ev.state === "no_subscription" ? email : null,
      benefit: {
        id: benefit.id,
        name: benefit.name,
        description: benefit.description,
        weekdays: benefit.weekdays,
        occurrences: benefit.occurrences,
        starts_on: benefit.starts_on,
        ends_on: benefit.ends_on,
      },
      venues,
      ...(qr ?? {}),
    },
  });
});

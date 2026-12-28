// benefit: beneficios del usuario con sesión y token del QR al activar uno.
//
// Body:
//   { action: "list" }                  -> { benefits: MyBenefit[], email }
//   { action: "get", slug, qr?: true }  -> { benefit: MyBenefit | null, email, qr_url?, expires_at? }
//   {} o { benefit_id }                 -> versión anterior de la app (un solo beneficio, siempre con QR)
// Respuesta: { ok: true, data } | { ok: false, error }
//   state: available | redeemed | not_today | no_subscription | inactive_subscription
//   El QR solo se firma con available y cuando se pide. El correo solo viene cuando no hay suscripción
//   (para el mensaje "Entraste con ...").
//
// El cliente nunca decide el resultado: lo calcula benefit_evaluate() en la base con la hora de Santiago.
// A diferencia de la RPC my_benefits(), aquí la suscripción se revisa en vivo en Ventipay si no figura activa.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders, json, normalizeEmail, siteOrigin } from "../_shared/http.ts";
import { ensureSubscriber, signQrToken } from "../_shared/benefit.ts";

/** Fila de benefits_for_user(): se reenvía tal cual a la app (tipo completo en src/lib/benefit.ts). */
interface MyBenefit {
  id: string;
  slug: string;
  name: string;
  description: string;
  weekdays: number[];
  occurrences: number[];
  starts_on: string | null;
  ends_on: string | null;
  state: string;
  period: string;
  today: string;
  next_date: string | null;
  redeemed_at: string | null;
  venues: { name: string; address: string | null }[];
}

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
  if (!user?.email) return json({ ok: false, error: "Inicia sesión para ver tus beneficios." }, 401);

  let body: { action?: unknown; slug?: unknown; qr?: unknown; benefit_id?: unknown } = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    // body vacío
  }

  const email = normalizeEmail(user.email);
  const sub = await ensureSubscriber(admin, email);
  if (sub.verifyFailed && sub.status !== "active") {
    return json({ ok: false, error: "No pudimos verificar tu suscripción. Intenta de nuevo en un momento." }, 503);
  }

  const { data, error } = await admin.rpc("benefits_for_user", { p_user: user.id });
  if (error) {
    console.error("benefit: benefits_for_user", error.message);
    return json({ ok: false, error: "No pudimos cargar tus beneficios. Intenta de nuevo." }, 500);
  }
  const all = (data ?? []) as MyBenefit[];
  const shownEmail = sub.status && sub.status !== "none" ? null : email;

  const signQr = async (b: MyBenefit) => {
    const { token, expiresAt } = await signQrToken(user.id, b.id);
    return { qr_url: `${siteOrigin(req)}/barista?t=${encodeURIComponent(token)}`, expires_at: expiresAt };
  };

  if (body.action === "list") return json({ ok: true, data: { benefits: all, email: shownEmail } });

  if (body.action === "get") {
    const b = all.find((x) => x.slug === body.slug) ?? null;
    const qr = b?.state === "available" && body.qr === true ? await signQr(b) : {};
    return json({ ok: true, data: { benefit: b, email: shownEmail, ...qr } });
  }

  // Versión anterior (/mi-cafe): el que se pide o, sin id, el primero disponible.
  const b = typeof body.benefit_id === "string"
    ? all.find((x) => x.id === body.benefit_id)
    : all.find((x) => x.state === "available") ?? all[0];
  if (!b) return json({ ok: true, data: { state: "unavailable", benefit: null, venues: [] } });
  return json({
    ok: true,
    data: {
      state: b.state,
      period: b.period,
      today: b.today,
      next_date: b.next_date,
      redeemed_at: b.redeemed_at,
      email: b.state === "no_subscription" ? email : null,
      benefit: {
        id: b.id,
        name: b.name,
        description: b.description,
        weekdays: b.weekdays,
        occurrences: b.occurrences,
        starts_on: b.starts_on,
        ends_on: b.ends_on,
      },
      venues: b.venues.map((v) => ({ name: v.name, address: v.address })),
      ...(b.state === "available" ? await signQr(b) : {}),
    },
  });
});

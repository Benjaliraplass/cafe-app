// venue: pantalla del barista (/barista). Pública: el acceso es la contraseña del local, no una cuenta de Dripo.
//
// Body: { action, ... }
//   login   { password }           -> { session, venue: { name, address }, expires_at }
//   session { session }            -> { venue: { name, address }, expires_at }
//   check   { session, t }         -> { result, check_id?, name?, description? }   (no canjea)
//   confirm { session, check_id }  -> { result, redemption_id? }                  (canjea)
//   logout  { session }            -> {}
// Errores de sesión: { ok: false, error, code: "session" } con 401 -> la app vuelve a pedir la contraseña.
//
// El token de sesión vive en el teléfono del local (30 días); en la base solo queda su sha256.
// Al barista se le devuelve solo el nombre del cliente: nunca el correo ni otros datos.
// result: ok | redeemed | not_today | no_subscription | inactive_subscription | unavailable | wrong_venue
//         | expired_code | invalid_code | check_expired | invalid | session_invalid | verify_failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { clientIp, corsHeaders, json, normalizeEmail, randomToken, sha256Hex } from "../_shared/http.ts";
import { ensureSubscriber, verifyQrToken } from "../_shared/benefit.ts";

interface Session {
  session_id: string;
  venue_id: string;
  venue_name: string;
  venue_address: string | null;
  expires_at: string;
}

const sessionError = () =>
  json({ ok: false, error: "La sesión del local se cerró. Ingresa la contraseña de nuevo.", code: "session" }, 401);

async function getSession(admin: SupabaseClient, token: unknown): Promise<Session | null> {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return null;
  const { data, error } = await admin.rpc("venue_session_get", { p_token_hash: await sha256Hex(token) });
  if (error) {
    console.error("venue_session_get", error.message);
    return null;
  }
  return (Array.isArray(data) ? data[0] : data) ?? null;
}

async function logAttempt(admin: SupabaseClient, reason: string, venueId: string, benefitId?: string, userId?: string) {
  await admin.from("benefit_attempts").insert({
    stage: "check",
    reason,
    venue_id: venueId,
    benefit_id: benefitId ?? null,
    user_id: userId ?? null,
  });
}

/** Revisa la suscripción del cliente (local y, si no está activa, Ventipay en vivo). */
async function subscriberOk(admin: SupabaseClient, userId: string): Promise<boolean> {
  const { data } = await admin.auth.admin.getUserById(userId);
  const email = normalizeEmail(data?.user?.email);
  if (!email) return true; // benefit_evaluate responderá no_subscription
  const sub = await ensureSubscriber(admin, email);
  return !(sub.verifyFailed && sub.status !== "active");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ ok: false, error: "Función sin configurar" }, 500);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Body inválido" }, 400);
  }

  switch (body.action) {
    case "login": {
      const password = typeof body.password === "string" ? body.password : "";
      if (!password || password.length > 200) return json({ ok: false, error: "Ingresa la contraseña del local." }, 400);
      const token = randomToken();
      const { data, error } = await admin.rpc("venue_login", {
        p_password: password,
        p_ip: clientIp(req),
        p_token_hash: await sha256Hex(token),
      });
      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row) {
        console.error("venue_login", error?.message);
        return json({ ok: false, error: "No pudimos verificar la contraseña. Intenta de nuevo." }, 500);
      }
      if (row.result === "locked") {
        return json({ ok: false, error: "Demasiados intentos. Espera 15 minutos y vuelve a intentar." }, 429);
      }
      if (row.result !== "ok") return json({ ok: false, error: "Contraseña incorrecta." }, 401);
      console.log(`venue login ok: ${row.venue_name}`);
      return json({
        ok: true,
        data: { session: token, venue: { name: row.venue_name, address: row.venue_address }, expires_at: row.expires_at },
      });
    }

    case "session": {
      const s = await getSession(admin, body.session);
      if (!s) return sessionError();
      return json({ ok: true, data: { venue: { name: s.venue_name, address: s.venue_address }, expires_at: s.expires_at } });
    }

    case "logout": {
      if (typeof body.session === "string") {
        await admin.rpc("venue_logout", { p_token_hash: await sha256Hex(body.session) });
      }
      return json({ ok: true, data: {} });
    }

    case "check": {
      const s = await getSession(admin, body.session);
      if (!s) return sessionError();
      const tok = await verifyQrToken(typeof body.t === "string" ? body.t : "");
      if (!tok.ok) {
        await logAttempt(admin, "invalid_code", s.venue_id);
        return json({ ok: true, data: { result: "invalid_code" } });
      }
      if (tok.expired) {
        await logAttempt(admin, "expired_code", s.venue_id, tok.benefitId, tok.userId);
        return json({ ok: true, data: { result: "expired_code" } });
      }
      if (!(await subscriberOk(admin, tok.userId))) {
        await logAttempt(admin, "verify_failed", s.venue_id, tok.benefitId, tok.userId);
        return json({ ok: true, data: { result: "verify_failed" } });
      }
      const { data, error } = await admin.rpc("benefit_check", {
        p_user: tok.userId,
        p_benefit: tok.benefitId,
        p_venue: s.venue_id,
        p_session: s.session_id,
      });
      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row) {
        console.error("benefit_check", error?.message);
        return json({ ok: false, error: "No pudimos validar el código. Intenta de nuevo." }, 500);
      }
      console.log(`venue check: ${row.result}`);
      return json({
        ok: true,
        data: row.result === "ok"
          ? { result: "ok", check_id: row.check_id, name: row.display_name, description: row.description }
          : { result: row.result },
      });
    }

    case "confirm": {
      const s = await getSession(admin, body.session);
      if (!s) return sessionError();
      const checkId = typeof body.check_id === "string" ? body.check_id : "";
      if (!/^[0-9a-f-]{36}$/i.test(checkId)) return json({ ok: true, data: { result: "invalid" } });

      // Revalida la suscripción antes de canjear (benefit_redeem revalida todo lo demás en una sola operación).
      const { data: chk } = await admin.from("benefit_checks").select("user_id").eq("id", checkId).maybeSingle();
      if (chk && !(await subscriberOk(admin, chk.user_id))) {
        return json({ ok: true, data: { result: "verify_failed" } });
      }
      const { data, error } = await admin.rpc("benefit_redeem", { p_check: checkId, p_session: s.session_id });
      const row = Array.isArray(data) ? data[0] : data;
      if (error || !row) {
        console.error("benefit_redeem", error?.message);
        return json({ ok: false, error: "No pudimos registrar la entrega. Intenta de nuevo." }, 500);
      }
      console.log(`venue confirm: ${row.result}`);
      return json({ ok: true, data: { result: row.result, redemption_id: row.redemption_id ?? null } });
    }

    default:
      return json({ ok: false, error: "Acción no válida" }, 400);
  }
});

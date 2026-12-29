// Lógica compartida por `benefit` (cliente) y `venue` (barista): token del QR y estado de suscripción.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { b64url, b64urlDecode } from "./http.ts";
import { lookupEmail, type SubscriberRow, ventipayKey } from "./ventipay.ts";

// ---------------------------------------------------------------------------------------------------------
// Token del QR: v1.<payload base64url>.<HMAC-SHA256 base64url>. Payload { u: user_id, b: benefit_id, e: exp (s) }.
// Secret BENEFIT_QR_SECRET. Vive 75 s; la ficha del beneficio lo renueva cada 55 s. Un pantallazo vence solo.
// ---------------------------------------------------------------------------------------------------------
export const QR_TTL_SECONDS = 75;

async function hmacKey(): Promise<CryptoKey> {
  const secret = Deno.env.get("BENEFIT_QR_SECRET");
  if (!secret || secret.length < 32) throw new Error("BENEFIT_QR_SECRET no configurado (mín. 32 caracteres)");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signQrToken(userId: string, benefitId: string): Promise<{ token: string; expiresAt: number }> {
  const exp = Math.floor(Date.now() / 1000) + QR_TTL_SECONDS;
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ u: userId, b: benefitId, e: exp })));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(), new TextEncoder().encode(`v1.${payload}`)));
  return { token: `v1.${payload}.${b64url(sig)}`, expiresAt: exp * 1000 };
}

export type TokenCheck =
  | { ok: true; userId: string; benefitId: string; expired: boolean }
  | { ok: false };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function verifyQrToken(token: string): Promise<TokenCheck> {
  const parts = (token ?? "").trim().split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return { ok: false };
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(),
      b64urlDecode(parts[2]),
      new TextEncoder().encode(`v1.${parts[1]}`),
    );
    if (!valid) return { ok: false };
    const p = JSON.parse(new TextDecoder().decode(b64urlDecode(parts[1])));
    if (!UUID_RE.test(p.u) || !UUID_RE.test(p.b) || typeof p.e !== "number") return { ok: false };
    return { ok: true, userId: p.u, benefitId: p.b, expired: Date.now() / 1000 > p.e };
  } catch {
    return { ok: false };
  }
}

// ---------------------------------------------------------------------------------------------------------
// Estado de suscripción de un correo: Orquesty (pedidos recientes), tabla local de Ventipay y, si no aparece como activo, Ventipay en vivo.
// Cubre suscriptores nuevos y pagos recientes. Un resultado no activo en vivo se reutiliza 2 minutos.
// ---------------------------------------------------------------------------------------------------------
export interface SubscriberState {
  status: string | null; // null = no se pudo saber
  verifyFailed: boolean;
}

export async function ensureSubscriber(admin: SupabaseClient, email: string): Promise<SubscriberState> {
  // Suscriptores nuevos (Orquesty): su lista es local, no hace falta preguntarle a Ventipay.
  const { data: orquesty, error: orquestyError } = await admin.rpc("orquesty_active", { p_email: email });
  if (orquestyError) console.error("ensureSubscriber: orquesty_active", orquestyError.message);
  if (orquesty === true) return { status: "active", verifyFailed: false };

  const { data: row } = await admin
    .from("ventipay_subscribers")
    .select("status, source, synced_at")
    .eq("email", email)
    .maybeSingle();
  if (row?.status === "active") return { status: "active", verifyFailed: false };
  if (row && row.source === "live" && Date.now() - new Date(row.synced_at).getTime() < 2 * 60 * 1000) {
    return { status: row.status, verifyFailed: false };
  }

  const key = ventipayKey();
  if (!key) {
    console.error("ensureSubscriber: falta VENTIPAY_API_KEY");
    return { status: row?.status ?? null, verifyFailed: true };
  }
  let live: SubscriberRow;
  try {
    live = await lookupEmail(key, email);
  } catch (e) {
    console.error("ensureSubscriber: Ventipay en vivo falló", e instanceof Error ? e.message : e);
    return { status: row?.status ?? null, verifyFailed: true };
  }
  await saveLive(admin, live);
  return { status: live.status, verifyFailed: false };
}

/** Guarda el resultado de una consulta en vivo; si está activo, también abre la puerta de entrada a Dripo. */
export async function saveLive(admin: SupabaseClient, live: SubscriberRow): Promise<void> {
  const { error } = await admin
    .from("ventipay_subscribers")
    .upsert({ ...live, source: "live", synced_at: new Date().toISOString() }, { onConflict: "email" });
  if (error) console.error("saveLive", error.message);
  if (live.status === "active") {
    await admin.from("allowlist").upsert({ email: live.email, source: "ventipay" }, { onConflict: "email", ignoreDuplicates: true });
  }
}

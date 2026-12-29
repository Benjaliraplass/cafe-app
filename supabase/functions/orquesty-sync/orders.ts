// Convierte eventos de pedido de Klaviyo en filas de orquesty_orders. Sin dependencias, para poder probarlo solo.

export interface OrderEvent {
  order_id?: unknown; // id del pedido en Shopify: es el mismo en "Placed Order" y en "Cancelled Order"
  order_name?: unknown;
  email?: unknown;
  created_at?: unknown;
  cancelled_at?: unknown; // solo en "Cancelled Order"
  tags?: unknown;
  items?: unknown;
}

export interface OrderRow {
  order_id: string;
  order_name: string | null;
  email: string;
  placed_at: string;
  cancelled_at: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const list = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : []).map((x) => String(x).trim().toLowerCase());

const iso = (v: unknown): string | null => {
  const d = typeof v === "string" && v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
};

export function toOrders(events: OrderEvent[]): OrderRow[] {
  const out: OrderRow[] = [];
  for (const e of events) {
    if (!e || typeof e !== "object") continue;
    if (!list(e.tags).includes("orquesty")) continue;
    if (!list(e.items).some((i) => i.startsWith("suscripci"))) continue;
    const order_id = String(e.order_id ?? "").trim();
    const email = typeof e.email === "string" ? e.email.trim().toLowerCase() : "";
    const placed_at = iso(e.created_at);
    if (!order_id || !placed_at || email.length > 254 || !EMAIL_RE.test(email)) continue;
    out.push({
      order_id,
      order_name: typeof e.order_name === "string" ? e.order_name : null,
      email,
      placed_at,
      cancelled_at: iso(e.cancelled_at),
    });
  }
  return out;
}

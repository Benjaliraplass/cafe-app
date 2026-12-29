-- Suscriptores de Orquesty (2026-12-29). Solución temporal hasta conectar la API o el webhook de Orquesty.
--
-- Las suscripciones nuevas se venden por Orquesty; las antiguas siguen en Ventipay. Orquesty crea un pedido en
-- Shopify por cada cobro (canal "Orquesty - Tostado Club", etiqueta ORQUESTY) y Shopify lo copia a Klaviyo.
-- n8n lee esos eventos cada hora y los manda a la Edge Function orquesty-sync, que los guarda aquí.
--
-- Regla: un correo está activo si tiene un pedido de suscripción de Orquesty no anulado en los últimos 35 días
-- (un mes más unos días de margen para la renovación). Quien cancela conserva el beneficio hasta que se cumple ese plazo.
-- Va en una tabla aparte porque ventipay-sync marca 'stale' a todo activo que no venga de Ventipay.

create table if not exists public.orquesty_orders (
  order_id text primary key,
  order_name text,
  email text not null check (email = lower(btrim(email))),
  placed_at timestamptz not null,
  cancelled_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists orquesty_orders_email_idx on public.orquesty_orders (email, placed_at desc);
alter table public.orquesty_orders enable row level security;
revoke all on public.orquesty_orders from anon, authenticated;
comment on table public.orquesty_orders is
  'Pedidos de suscripción de Orquesty (Shopify -> Klaviyo -> n8n -> orquesty-sync). Sin políticas: solo service role.';

create or replace function public.orquesty_active(p_email text, p_at timestamptz default now())
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orquesty_orders o
    where o.email = lower(btrim(p_email))
      and o.cancelled_at is null
      and o.placed_at > p_at - interval '35 days'
  )
$$;
revoke execute on function public.orquesty_active(text, timestamptz) from public, anon, authenticated;
grant execute on function public.orquesty_active(text, timestamptz) to service_role;

-- Estado de un correo sumando las dos fuentes: basta estar activo en una. Null = no aparece en ninguna.
create or replace function public.subscription_status(p_email text, p_at timestamptz default now())
returns text language sql stable security definer set search_path = '' as $$
  select case
    when public.orquesty_active(p_email, p_at) then 'active'
    else (select s.status from public.ventipay_subscribers s where s.email = lower(btrim(p_email)))
  end
$$;
revoke execute on function public.subscription_status(text, timestamptz) from public, anon, authenticated;
grant execute on function public.subscription_status(text, timestamptz) to service_role;

-- Guarda los pedidos y abre la puerta de entrada a Dripo. Idempotente; una anulación nunca se deshace.
create or replace function public.orquesty_apply(p_orders jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_orders int;
  v_allow int;
begin
  insert into public.orquesty_orders as t (order_id, order_name, email, placed_at, cancelled_at)
  select x.order_id, max(x.order_name), max(lower(btrim(x.email))), min(x.placed_at), max(x.cancelled_at)
  from jsonb_to_recordset(p_orders)
    as x(order_id text, order_name text, email text, placed_at timestamptz, cancelled_at timestamptz)
  where x.order_id is not null and x.placed_at is not null and btrim(coalesce(x.email, '')) <> ''
  group by x.order_id
  on conflict (order_id) do update
    set email = excluded.email,
        cancelled_at = coalesce(t.cancelled_at, excluded.cancelled_at),
        updated_at = now();
  get diagnostics v_orders = row_count;

  insert into public.allowlist (email, source)
  select distinct o.email, 'orquesty' from public.orquesty_orders o where public.orquesty_active(o.email)
  on conflict (email) do nothing;
  get diagnostics v_allow = row_count;

  return jsonb_build_object(
    'orders', v_orders,
    'allowlist_added', v_allow,
    'active', (select count(distinct o.email) from public.orquesty_orders o where public.orquesty_active(o.email))
  );
end;
$$;
revoke execute on function public.orquesty_apply(jsonb) from public, anon, authenticated;
grant execute on function public.orquesty_apply(jsonb) to service_role;

-- Las dos funciones que siguen son las de 20261228150000 con un solo cambio: leen subscription_status().
create or replace function public.benefit_evaluate(p_user uuid, p_benefit uuid, p_at timestamptz default now())
returns table (state text, period text, today date, next_date date, redeemed_at timestamptz, sub_status text)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_b public.benefits%rowtype;
  v_email text;
  v_sub text;
  v_today date := public.santiago_date(p_at);
  v_period text := public.benefit_period(p_at);
  v_red timestamptz;
  v_next date;
begin
  select * into v_b from public.benefits where id = p_benefit;
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = p_user;
  v_sub := public.subscription_status(v_email, p_at); -- Ventipay u Orquesty; null si no aparece en ninguna

  if v_b.id is null or not v_b.active
     or (v_b.ends_on is not null and v_today > v_b.ends_on)
     or (v_b.visible_from is not null and v_today < v_b.visible_from) then
    return query select 'unavailable'::text, v_period, v_today, null::date, null::timestamptz, v_sub; return;
  end if;
  if v_sub is null or v_sub = 'none' then
    return query select 'no_subscription'::text, v_period, v_today, null::date, null::timestamptz, v_sub; return;
  end if;
  if v_sub <> 'active' then
    return query select 'inactive_subscription'::text, v_period, v_today, null::date, null::timestamptz, v_sub; return;
  end if;

  select r.redeemed_at into v_red from public.benefit_redemptions r
  where r.benefit_id = p_benefit and r.user_id = p_user and r.period = v_period and r.voided_at is null;
  if v_red is not null then
    -- Primer día válido del mes siguiente; null si el beneficio termina antes.
    select d into v_next
    from public.benefit_rule_dates(
      (date_trunc('month', v_today::timestamp) + interval '1 month')::date, 400,
      v_b.weekdays, v_b.occurrences, v_b.starts_on, v_b.ends_on) d
    limit 1;
    return query select 'redeemed'::text, v_period, v_today, v_next, v_red, v_sub; return;
  end if;

  if not public.benefit_rule_allows(v_today, v_b.weekdays, v_b.occurrences, v_b.starts_on, v_b.ends_on) then
    select d into v_next
    from public.benefit_rule_dates(v_today + 1, 400, v_b.weekdays, v_b.occurrences, v_b.starts_on, v_b.ends_on) d
    limit 1;
    return query select 'not_today'::text, v_period, v_today, v_next, null::timestamptz, v_sub; return;
  end if;

  return query select 'available'::text, v_period, v_today, null::date, null::timestamptz, v_sub;
end;
$$;
revoke execute on function public.benefit_evaluate(uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function public.my_benefit_hint()
returns table (
  benefit_active boolean, subscriber boolean, state text, next_date date, period text, venue text, venues integer
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_all jsonb := public.benefits_for_user(v_uid);
  v_b jsonb;
begin
  select x into v_b from jsonb_array_elements(v_all) with ordinality t(x, n)
  order by (x ->> 'state' = 'available') desc, n limit 1;
  benefit_active := v_b is not null;
  subscriber := exists (
    select 1 from auth.users u
    where u.id = v_uid and public.subscription_status(u.email::text) = 'active'
  );
  if v_b is not null then
    state := v_b ->> 'state';
    next_date := (v_b ->> 'next_date')::date;
    period := v_b ->> 'period';
    venue := v_b -> 'venues' -> 0 ->> 'name';
    venues := jsonb_array_length(v_b -> 'venues');
  end if;
  return next;
end;
$$;
revoke execute on function public.my_benefit_hint() from public, anon;
grant execute on function public.my_benefit_hint() to authenticated;

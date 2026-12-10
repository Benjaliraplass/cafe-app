-- Beneficio "Café gratis" para suscriptores de Tostado Club en locales aliados (decidido 2026-12-09).
--
-- Modelo genérico: un beneficio (regla de días, fechas, activo) aplica en uno o varios locales.
-- Elegible = el correo de la cuenta tiene una suscripción `active` en Ventipay (ver SPEC §5 `benefit`).
-- Límite: 1 canje por usuario y beneficio por mes calendario de America/Santiago. Un canje anulado libera el mes.
--
-- Toda la lógica de reglas vive aquí (una sola implementación): la usan las Edge Functions `benefit` y `venue`
-- y la vista previa del admin. Fechas y meses siempre en America/Santiago.

-- ---------------------------------------------------------------------------------------------------------
-- Suscriptores de Ventipay (solo service role). Una fila por correo normalizado con el mejor estado del correo.
-- status: estado de Ventipay ('active', 'past_due', 'unpaid', 'suspended', 'canceled', 'incomplete', ...),
--         'none' (consulta en vivo: el correo no tiene cliente ni suscripción) o 'stale' (estaba activa y no
--         apareció en la última sincronización; se confirma en vivo al usarla).
-- ---------------------------------------------------------------------------------------------------------
create table if not exists public.ventipay_subscribers (
  email text primary key check (email = lower(btrim(email))),
  status text not null,
  customer_id text,
  subscription_id text,
  first_name text,
  last_name text,
  source text not null default 'sync' check (source in ('sync', 'live')),
  synced_at timestamptz not null default now()
);
create index if not exists ventipay_subscribers_status_idx on public.ventipay_subscribers (status);
alter table public.ventipay_subscribers enable row level security;
comment on table public.ventipay_subscribers is 'Estado de suscripción en Ventipay por correo. Sin políticas: solo service role.';

-- ---------------------------------------------------------------------------------------------------------
-- Beneficios, locales y relación
-- ---------------------------------------------------------------------------------------------------------
create table if not exists public.benefits (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '1 café en base a espresso',
  active boolean not null default false,
  -- Días ISO: 1 = lunes ... 7 = domingo. Vacío = todos.
  weekdays smallint[] not null default '{}' check (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  -- Ocurrencia del día dentro del mes (1 = días 1-7, 2 = días 8-14, ... 5 = días 29-31). Vacío = todas.
  occurrences smallint[] not null default '{}' check (occurrences <@ '{1,2,3,4,5}'::smallint[]),
  starts_on date,
  ends_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or ends_on >= starts_on)
);
alter table public.benefits enable row level security;

create table if not exists public.partner_venues (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.partner_venues enable row level security;

create table if not exists public.benefit_venues (
  benefit_id uuid not null references public.benefits (id) on delete cascade,
  venue_id uuid not null references public.partner_venues (id) on delete cascade,
  primary key (benefit_id, venue_id)
);
create index if not exists benefit_venues_venue_idx on public.benefit_venues (venue_id);
alter table public.benefit_venues enable row level security;

-- Lectura para cualquier usuario con sesión (nombre y dirección del local, regla); escribe solo admin.
drop policy if exists benefits_select on public.benefits;
create policy benefits_select on public.benefits for select to authenticated using (true);
drop policy if exists benefits_admin_write on public.benefits;
create policy benefits_admin_write on public.benefits for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists partner_venues_select on public.partner_venues;
create policy partner_venues_select on public.partner_venues for select to authenticated using (true);
drop policy if exists partner_venues_admin_write on public.partner_venues;
create policy partner_venues_admin_write on public.partner_venues for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists benefit_venues_select on public.benefit_venues;
create policy benefit_venues_select on public.benefit_venues for select to authenticated using (true);
drop policy if exists benefit_venues_admin_write on public.benefit_venues;
create policy benefit_venues_admin_write on public.benefit_venues for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ---------------------------------------------------------------------------------------------------------
-- Acceso del barista: contraseña por local (bcrypt), sesiones de 30 días e intentos (solo service role)
-- ---------------------------------------------------------------------------------------------------------
create table if not exists public.venue_secrets (
  venue_id uuid primary key references public.partner_venues (id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.venue_secrets enable row level security;
comment on table public.venue_secrets is 'Hash bcrypt de la contraseña de cada local. Sin políticas: solo service role.';

create table if not exists public.venue_sessions (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.partner_venues (id) on delete cascade,
  token_hash text not null unique, -- sha256 hex del token que guarda el dispositivo
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create index if not exists venue_sessions_venue_idx on public.venue_sessions (venue_id);
alter table public.venue_sessions enable row level security;

create table if not exists public.venue_login_attempts (
  id bigint generated always as identity primary key,
  ip text not null,
  ok boolean not null,
  ts timestamptz not null default now()
);
create index if not exists venue_login_attempts_ip_ts_idx on public.venue_login_attempts (ip, ts);
create index if not exists venue_login_attempts_ts_idx on public.venue_login_attempts (ts);
alter table public.venue_login_attempts enable row level security;

-- ---------------------------------------------------------------------------------------------------------
-- Verificaciones (verde del barista, válidas 3 minutos para confirmar), canjes e intentos rechazados
-- ---------------------------------------------------------------------------------------------------------
create table if not exists public.benefit_checks (
  id uuid primary key default gen_random_uuid(),
  benefit_id uuid not null references public.benefits (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  venue_id uuid not null references public.partner_venues (id) on delete cascade,
  session_id uuid not null references public.venue_sessions (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists benefit_checks_benefit_idx on public.benefit_checks (benefit_id);
create index if not exists benefit_checks_user_idx on public.benefit_checks (user_id);
create index if not exists benefit_checks_venue_idx on public.benefit_checks (venue_id);
create index if not exists benefit_checks_session_idx on public.benefit_checks (session_id);
alter table public.benefit_checks enable row level security;

create table if not exists public.benefit_redemptions (
  id uuid primary key default gen_random_uuid(),
  benefit_id uuid not null references public.benefits (id) on delete restrict,
  -- Si se borra la cuenta, el canje queda (para la cuenta mensual del local) sin usuario.
  user_id uuid references auth.users (id) on delete set null,
  venue_id uuid not null references public.partner_venues (id) on delete restrict,
  check_id uuid unique references public.benefit_checks (id) on delete set null,
  session_id uuid references public.venue_sessions (id) on delete set null,
  redeemed_at timestamptz not null default now(),
  period text not null check (period ~ '^[0-9]{4}-[0-9]{2}$'), -- YYYY-MM en America/Santiago
  voided_at timestamptz,
  void_reason text,
  voided_by uuid references auth.users (id) on delete set null
);
-- Un canje vigente por beneficio, usuario y mes: impide el doble canje aunque lleguen dos confirmaciones a la vez.
create unique index if not exists benefit_redemptions_once_per_period
  on public.benefit_redemptions (benefit_id, user_id, period) where voided_at is null;
create index if not exists benefit_redemptions_benefit_period_idx on public.benefit_redemptions (benefit_id, period);
create index if not exists benefit_redemptions_user_idx on public.benefit_redemptions (user_id);
create index if not exists benefit_redemptions_venue_idx on public.benefit_redemptions (venue_id, period);
create index if not exists benefit_redemptions_session_idx on public.benefit_redemptions (session_id);
create index if not exists benefit_redemptions_voided_by_idx on public.benefit_redemptions (voided_by);
alter table public.benefit_redemptions enable row level security;

drop policy if exists benefit_redemptions_select on public.benefit_redemptions;
create policy benefit_redemptions_select on public.benefit_redemptions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

-- Diagnóstico: escaneos y confirmaciones rechazados con su motivo (sin FKs: es un registro).
create table if not exists public.benefit_attempts (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  stage text not null check (stage in ('check', 'confirm')),
  reason text not null,
  benefit_id uuid,
  venue_id uuid,
  user_id uuid
);
create index if not exists benefit_attempts_ts_idx on public.benefit_attempts (ts);
alter table public.benefit_attempts enable row level security;

-- ---------------------------------------------------------------------------------------------------------
-- Reglas (puras): fecha y mes en Santiago, regla de días, fechas válidas
-- ---------------------------------------------------------------------------------------------------------
create or replace function public.santiago_date(p_at timestamptz default now())
returns date language sql stable set search_path = '' as $$
  select (p_at at time zone 'America/Santiago')::date
$$;

create or replace function public.benefit_period(p_at timestamptz default now())
returns text language sql stable set search_path = '' as $$
  select to_char(p_at at time zone 'America/Santiago', 'YYYY-MM')
$$;

-- ¿La regla permite este día? Ocurrencia = qué número de ese día de la semana es dentro del mes
-- (el primer miércoles cae entre el 1 y el 7, el segundo entre el 8 y el 14, etc.).
create or replace function public.benefit_rule_allows(
  p_day date,
  p_weekdays smallint[],
  p_occurrences smallint[],
  p_starts date default null,
  p_ends date default null
)
returns boolean language sql immutable set search_path = '' as $$
  select (p_starts is null or p_day >= p_starts)
     and (p_ends is null or p_day <= p_ends)
     and (coalesce(cardinality(p_weekdays), 0) = 0
          or extract(isodow from p_day)::smallint = any (p_weekdays))
     and (coalesce(cardinality(p_occurrences), 0) = 0
          or ((extract(day from p_day)::int - 1) / 7 + 1)::smallint = any (p_occurrences))
$$;

-- Fechas válidas desde p_from durante p_days días (máx. 400). La usa la vista previa del admin con la regla
-- en edición (sin guardar) y "Mi café" para decir cuándo vuelve a aplicar.
create or replace function public.benefit_rule_dates(
  p_from date,
  p_days int,
  p_weekdays smallint[],
  p_occurrences smallint[],
  p_starts date default null,
  p_ends date default null
)
returns setof date language sql immutable set search_path = '' as $$
  select d::date
  from generate_series(p_from::timestamp, (p_from + (least(greatest(coalesce(p_days, 1), 1), 400) - 1))::timestamp, interval '1 day') d
  where public.benefit_rule_allows(d::date, p_weekdays, p_occurrences, p_starts, p_ends)
  order by 1
$$;
grant execute on function public.benefit_rule_dates(date, int, smallint[], smallint[], date, date) to authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- Evaluación del beneficio para un usuario en un momento dado (solo service role)
-- state: available | redeemed | not_today | unavailable | no_subscription | inactive_subscription
-- ---------------------------------------------------------------------------------------------------------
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
  select s.status into v_sub from public.ventipay_subscribers s where s.email = v_email; -- null si no hay fila

  if v_b.id is null or not v_b.active or (v_b.ends_on is not null and v_today > v_b.ends_on) then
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
    return query select 'redeemed'::text, v_period, v_today, null::date, v_red, v_sub; return;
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

-- Nombre que ve el barista: nombre del perfil; si no hay, nombre en Ventipay; si no, genérico. Nunca el correo:
-- handle_new_user() deja como nombre la parte del correo antes de la @ cuando la cuenta no trae nombre
-- (39 de 370 perfiles al 2026-12-09), así que ese valor se descarta.
create or replace function public.benefit_display_name(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    case when lower(btrim(p.display_name)) = lower(split_part(u.email, '@', 1)) then null
         else nullif(btrim(p.display_name), '') end,
    nullif(btrim(concat_ws(' ', nullif(btrim(s.first_name), ''), nullif(left(btrim(s.last_name), 1) || '.', '.'))), ''),
    'Cliente Tostado Club'
  )
  from auth.users u
  left join public.profiles p on p.id = u.id
  left join public.ventipay_subscribers s on s.email = lower(btrim(u.email))
  where u.id = p_user
$$;
revoke execute on function public.benefit_display_name(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- Barista: login, sesión, verificación (escanear no canjea) y canje (solo service role, vía Edge Function venue)
-- ---------------------------------------------------------------------------------------------------------
-- Límite: 5 fallos por IP en 15 minutos, y 30 fallos en total en 15 minutos (frena un ataque repartido).
create or replace function public.venue_login(p_password text, p_ip text, p_token_hash text)
returns table (result text, venue_id uuid, venue_name text, venue_address text, session_id uuid, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_ip text := left(coalesce(nullif(btrim(p_ip), ''), 'desconocida'), 64);
  v_venue public.partner_venues%rowtype;
  v_session public.venue_sessions%rowtype;
begin
  delete from public.venue_login_attempts where ts < now() - interval '1 day';
  if (select count(*) from public.venue_login_attempts a where a.ip = v_ip and not a.ok and a.ts > now() - interval '15 minutes') >= 5
     or (select count(*) from public.venue_login_attempts a where not a.ok and a.ts > now() - interval '15 minutes') >= 30 then
    return query select 'locked'::text, null::uuid, null::text, null::text, null::uuid, null::timestamptz; return;
  end if;

  select v.* into v_venue
  from public.venue_secrets s
  join public.partner_venues v on v.id = s.venue_id
  where v.active and s.password_hash = extensions.crypt(coalesce(p_password, ''), s.password_hash)
  limit 1;

  if v_venue.id is null then
    insert into public.venue_login_attempts (ip, ok) values (v_ip, false);
    return query select 'wrong'::text, null::uuid, null::text, null::text, null::uuid, null::timestamptz; return;
  end if;

  insert into public.venue_login_attempts (ip, ok) values (v_ip, true);
  insert into public.venue_sessions (venue_id, token_hash) values (v_venue.id, p_token_hash)
  returning * into v_session;
  return query select 'ok'::text, v_venue.id, v_venue.name, v_venue.address, v_session.id, v_session.expires_at;
end;
$$;
revoke execute on function public.venue_login(text, text, text) from public, anon, authenticated;

create or replace function public.venue_session_get(p_token_hash text)
returns table (session_id uuid, venue_id uuid, venue_name text, venue_address text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  update public.venue_sessions s set last_seen_at = now()
  from public.partner_venues v
  where s.token_hash = p_token_hash and v.id = s.venue_id
    and s.revoked_at is null and s.expires_at > now() and v.active
  returning s.id, v.id, v.name, v.address, s.expires_at;
end;
$$;
revoke execute on function public.venue_session_get(text) from public, anon, authenticated;

create or replace function public.venue_logout(p_token_hash text)
returns void language sql security definer set search_path = '' as $$
  update public.venue_sessions set revoked_at = now() where token_hash = p_token_hash and revoked_at is null
$$;
revoke execute on function public.venue_logout(text) from public, anon, authenticated;

-- Verificación al escanear. Con verde deja una verificación válida 3 minutos para confirmar.
-- result: ok | redeemed | not_today | unavailable | no_subscription | inactive_subscription | wrong_venue
create or replace function public.benefit_check(
  p_user uuid, p_benefit uuid, p_venue uuid, p_session uuid, p_at timestamptz default now()
)
returns table (result text, check_id uuid, display_name text, description text)
language plpgsql security definer set search_path = '' as $$
declare
  v_state text;
  v_check uuid;
begin
  select e.state into v_state from public.benefit_evaluate(p_user, p_benefit, p_at) e;
  if v_state = 'available' and not exists (
    select 1 from public.benefit_venues bv join public.partner_venues v on v.id = bv.venue_id
    where bv.benefit_id = p_benefit and bv.venue_id = p_venue and v.active
  ) then
    v_state := 'wrong_venue';
  end if;

  if v_state <> 'available' then
    insert into public.benefit_attempts (stage, reason, benefit_id, venue_id, user_id)
    values ('check', v_state, p_benefit, p_venue, p_user);
    return query select v_state, null::uuid, null::text, null::text; return;
  end if;

  insert into public.benefit_checks (benefit_id, user_id, venue_id, session_id, created_at, expires_at)
  values (p_benefit, p_user, p_venue, p_session, p_at, p_at + interval '3 minutes')
  returning id into v_check;
  return query
  select 'ok'::text, v_check, public.benefit_display_name(p_user), b.description
  from public.benefits b where b.id = p_benefit;
end;
$$;
revoke execute on function public.benefit_check(uuid, uuid, uuid, uuid, timestamptz) from public, anon, authenticated;

-- Canje al tocar "Entregar café": revalida sesión, verificación, suscripción, regla de días, local y límite
-- mensual en una sola transacción. Idempotente: si la misma verificación ya se canjeó, devuelve ese canje.
-- result: ok | invalid | check_expired | session_invalid | redeemed | not_today | unavailable
--         | no_subscription | inactive_subscription | wrong_venue
create or replace function public.benefit_redeem(p_check uuid, p_session uuid, p_at timestamptz default now())
returns table (result text, redemption_id uuid)
language plpgsql security definer set search_path = '' as $$
declare
  v_c public.benefit_checks%rowtype;
  v_state text;
  v_red uuid;
begin
  select * into v_c from public.benefit_checks c where c.id = p_check for update;
  if v_c.id is null or v_c.session_id <> p_session then
    insert into public.benefit_attempts (stage, reason) values ('confirm', 'invalid');
    return query select 'invalid'::text, null::uuid; return;
  end if;

  if v_c.used_at is not null then
    select r.id into v_red from public.benefit_redemptions r where r.check_id = v_c.id and r.voided_at is null;
    if v_red is not null then
      return query select 'ok'::text, v_red; return;
    end if;
  end if;

  if not exists (
    select 1 from public.venue_sessions s
    where s.id = p_session and s.revoked_at is null and s.expires_at > p_at
  ) then
    v_state := 'session_invalid';
  elsif p_at > v_c.expires_at then
    v_state := 'check_expired';
  else
    select e.state into v_state from public.benefit_evaluate(v_c.user_id, v_c.benefit_id, p_at) e;
    if v_state = 'available' and not exists (
      select 1 from public.benefit_venues bv join public.partner_venues v on v.id = bv.venue_id
      where bv.benefit_id = v_c.benefit_id and bv.venue_id = v_c.venue_id and v.active
    ) then
      v_state := 'wrong_venue';
    end if;
  end if;

  if v_state is distinct from 'available' then
    insert into public.benefit_attempts (stage, reason, benefit_id, venue_id, user_id)
    values ('confirm', v_state, v_c.benefit_id, v_c.venue_id, v_c.user_id);
    return query select v_state, null::uuid; return;
  end if;

  begin
    insert into public.benefit_redemptions (benefit_id, user_id, venue_id, check_id, session_id, redeemed_at, period)
    values (v_c.benefit_id, v_c.user_id, v_c.venue_id, v_c.id, p_session, p_at, public.benefit_period(p_at))
    returning id into v_red;
  exception when unique_violation then
    insert into public.benefit_attempts (stage, reason, benefit_id, venue_id, user_id)
    values ('confirm', 'redeemed', v_c.benefit_id, v_c.venue_id, v_c.user_id);
    return query select 'redeemed'::text, null::uuid; return;
  end;

  update public.benefit_checks set used_at = p_at where id = v_c.id;
  return query select 'ok'::text, v_red;
end;
$$;
revoke execute on function public.benefit_redeem(uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- Usuario: pista barata para Inicio y Perfil (solo la tabla local, sin llamar a Ventipay)
-- ---------------------------------------------------------------------------------------------------------
create or replace function public.my_benefit_hint()
returns table (benefit_active boolean, subscriber boolean)
language sql stable security definer set search_path = '' as $$
  select
    exists (select 1 from public.benefits b where b.active),
    exists (
      select 1 from auth.users u
      join public.ventipay_subscribers s on s.email = lower(btrim(u.email))
      where u.id = (select auth.uid()) and s.status = 'active'
    )
$$;
revoke execute on function public.my_benefit_hint() from public, anon;
grant execute on function public.my_benefit_hint() to authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- Admin (exigen is_admin())
-- ---------------------------------------------------------------------------------------------------------
-- Cambia la contraseña de un local (mín. 8 caracteres, distinta a la de otros locales) y cierra sus sesiones.
create or replace function public.admin_set_venue_password(p_venue uuid, p_password text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Solo admin'; end if;
  if p_password is null or length(p_password) < 8 then
    raise exception 'La contraseña debe tener al menos 8 caracteres';
  end if;
  if exists (
    select 1 from public.venue_secrets s
    where s.venue_id <> p_venue and s.password_hash = extensions.crypt(p_password, s.password_hash)
  ) then
    raise exception 'Esa contraseña ya la usa otro local';
  end if;
  insert into public.venue_secrets (venue_id, password_hash, updated_at)
  values (p_venue, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now())
  on conflict (venue_id) do update set password_hash = excluded.password_hash, updated_at = now();
  update public.venue_sessions set revoked_at = now() where venue_id = p_venue and revoked_at is null;
end;
$$;
revoke execute on function public.admin_set_venue_password(uuid, text) from public, anon;
grant execute on function public.admin_set_venue_password(uuid, text) to authenticated;

create or replace function public.admin_venue_status()
returns table (venue_id uuid, has_password boolean, password_updated_at timestamptz, active_sessions int)
language sql stable security definer set search_path = '' as $$
  select v.id, s.venue_id is not null, s.updated_at,
         (select count(*)::int from public.venue_sessions x
          where x.venue_id = v.id and x.revoked_at is null and x.expires_at > now())
  from public.partner_venues v
  left join public.venue_secrets s on s.venue_id = v.id
  where public.is_admin()
$$;
revoke execute on function public.admin_venue_status() from public, anon;
grant execute on function public.admin_venue_status() to authenticated;

create or replace function public.admin_benefit_redemptions(p_period text default null, p_venue uuid default null)
returns table (
  id uuid, redeemed_at timestamptz, period text, benefit_name text, venue_id uuid, venue_name text,
  user_id uuid, display_name text, email text, voided_at timestamptz, void_reason text
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.redeemed_at, r.period, b.name, v.id, v.name, r.user_id,
         case when r.user_id is null then 'Cuenta eliminada' else public.benefit_display_name(r.user_id) end,
         u.email::text, r.voided_at, r.void_reason
  from public.benefit_redemptions r
  join public.benefits b on b.id = r.benefit_id
  join public.partner_venues v on v.id = r.venue_id
  left join auth.users u on u.id = r.user_id
  where public.is_admin()
    and (p_period is null or r.period = p_period)
    and (p_venue is null or r.venue_id = p_venue)
  order by r.redeemed_at desc
$$;
revoke execute on function public.admin_benefit_redemptions(text, uuid) from public, anon;
grant execute on function public.admin_benefit_redemptions(text, uuid) to authenticated;

create or replace function public.admin_void_redemption(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Solo admin'; end if;
  if p_reason is null or btrim(p_reason) = '' then raise exception 'Indica el motivo'; end if;
  update public.benefit_redemptions
  set voided_at = now(), void_reason = left(btrim(p_reason), 300), voided_by = auth.uid()
  where id = p_id and voided_at is null;
  if not found then raise exception 'Canje no encontrado o ya anulado'; end if;
end;
$$;
revoke execute on function public.admin_void_redemption(uuid, text) from public, anon;
grant execute on function public.admin_void_redemption(uuid, text) to authenticated;

-- Rechazos por motivo en un mes (Santiago), para diagnóstico.
create or replace function public.admin_benefit_attempts(p_period text)
returns table (stage text, reason text, n int)
language sql stable security definer set search_path = '' as $$
  select a.stage, a.reason, count(*)::int
  from public.benefit_attempts a
  where public.is_admin() and public.benefit_period(a.ts) = p_period
  group by 1, 2 order by 3 desc
$$;
revoke execute on function public.admin_benefit_attempts(text) from public, anon;
grant execute on function public.admin_benefit_attempts(text) to authenticated;

create or replace function public.admin_ventipay_summary()
returns table (active int, total int, last_sync_at timestamptz, allowlist_ventipay int)
language sql stable security definer set search_path = '' as $$
  select
    (select count(*)::int from public.ventipay_subscribers where status = 'active'),
    (select count(*)::int from public.ventipay_subscribers),
    (select max(synced_at) from public.ventipay_subscribers where source = 'sync'),
    (select count(*)::int from public.allowlist where source = 'ventipay')
  where public.is_admin()
$$;
revoke execute on function public.admin_ventipay_summary() from public, anon;
grant execute on function public.admin_ventipay_summary() to authenticated;

-- ---------------------------------------------------------------------------------------------------------
-- Datos iniciales: un beneficio (apagado hasta el lanzamiento) y un local
-- ---------------------------------------------------------------------------------------------------------
insert into public.benefits (slug, name, description, active)
values ('cafe-gratis-tostado-club', 'Café gratis Tostado Club', '1 café en base a espresso', false)
on conflict (slug) do nothing;

insert into public.partner_venues (name, address)
select 'Below MUT', null
where not exists (select 1 from public.partner_venues where name = 'Below MUT');

insert into public.benefit_venues (benefit_id, venue_id)
select b.id, v.id from public.benefits b, public.partner_venues v
where b.slug = 'cafe-gratis-tostado-club' and v.name = 'Below MUT'
on conflict do nothing;

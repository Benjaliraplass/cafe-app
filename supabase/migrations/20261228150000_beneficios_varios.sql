-- Beneficios: varios a la vez, cada uno con su local, su contenido y su ficha (2026-12-28).
--
-- Hasta aquí la app mostraba un solo beneficio (el activo más antiguo) en /mi-cafe. Ahora hay una página de
-- beneficios (/beneficios) y una ficha por beneficio (/beneficios/:slug). Las reglas de canje no cambian:
-- 1 canje por persona y por beneficio en cada mes calendario de Santiago.
--
-- Se mantienen my_benefit_hint() y la llamada sin parámetros a la Edge Function `benefit` para los teléfonos
-- que todavía tienen la versión anterior de la app instalada.

-- ---------------------------------------------------------------------------------------------------------
-- Contenido de la ficha
-- ---------------------------------------------------------------------------------------------------------
alter table public.benefits
  add column if not exists items text[] not null default '{}',
  add column if not exists terms text,
  add column if not exists visible_from date;
comment on column public.benefits.items is 'Qué se puede elegir ("Espresso", "Americano"...). Vacío = basta la descripción.';
comment on column public.benefits.terms is 'Condiciones extra, una por línea. Las de suscripción, límite y fechas las agrega la app.';
comment on column public.benefits.visible_from is 'Desde qué día se ve en la app (Santiago). Antes nadie lo ve ni lo canjea. Null = apenas se activa.';

alter table public.partner_venues
  add column if not exists instagram text,
  add column if not exists maps_url text,
  add column if not exists photo_path text,
  add column if not exists hours jsonb;
alter table public.partner_venues drop constraint if exists partner_venues_hours_object;
alter table public.partner_venues add constraint partner_venues_hours_object
  check (hours is null or jsonb_typeof(hours) = 'object');
comment on column public.partner_venues.hours is
  'Horario por día ISO: {"2": ["09:30","16:30"], ...}. Día ausente = cerrado. Null = sin horario cargado. Solo informativo: no bloquea el canje.';
comment on column public.partner_venues.photo_path is 'Ruta en el bucket público coffee-photos.';

-- ---------------------------------------------------------------------------------------------------------
-- Evaluación: suma visible_from y, con el beneficio ya usado, cuándo vuelve (null = no vuelve)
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

-- ---------------------------------------------------------------------------------------------------------
-- Lista de beneficios de un usuario: los que se ven hoy, con su estado y sus locales activos.
-- Orden: los que ya partieron primero; dentro de cada grupo, el que termina antes.
-- ---------------------------------------------------------------------------------------------------------
create or replace function public.benefits_for_user(p_user uuid, p_at timestamptz default now())
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', b.id, 'slug', b.slug, 'name', b.name, 'description', b.description,
      'items', to_jsonb(b.items), 'terms', b.terms,
      'weekdays', to_jsonb(b.weekdays), 'occurrences', to_jsonb(b.occurrences),
      'starts_on', b.starts_on, 'ends_on', b.ends_on,
      'state', e.state, 'period', e.period, 'today', e.today, 'next_date', e.next_date, 'redeemed_at', e.redeemed_at,
      'venues', (
        select coalesce(jsonb_agg(jsonb_build_object(
          'name', v.name, 'address', v.address, 'instagram', v.instagram, 'maps_url', v.maps_url,
          'photo_path', v.photo_path, 'hours', v.hours
        ) order by v.name), '[]'::jsonb)
        from public.benefit_venues bv
        join public.partner_venues v on v.id = bv.venue_id
        where bv.benefit_id = b.id and v.active
      )
    )
    order by (b.starts_on is not null and b.starts_on > e.today), b.ends_on nulls last, b.created_at, b.id
  ), '[]'::jsonb)
  from public.benefits b
  cross join lateral public.benefit_evaluate(p_user, b.id, p_at) e
  where p_user is not null and b.active and e.state <> 'unavailable'
$$;
revoke execute on function public.benefits_for_user(uuid, timestamptz) from public, anon, authenticated;

-- Para la app: solo la tabla local, sin Ventipay en vivo (Inicio, Perfil y el seguimiento del canje con el QR abierto).
create or replace function public.my_benefits()
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.benefits_for_user((select auth.uid()))
$$;
revoke execute on function public.my_benefits() from public, anon;
grant execute on function public.my_benefits() to authenticated;

-- Versión anterior de la app: mismo formato, eligiendo entre los beneficios que se ven hoy.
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
    join public.ventipay_subscribers s on s.email = lower(btrim(u.email))
    where u.id = v_uid and s.status = 'active'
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

-- ---------------------------------------------------------------------------------------------------------
-- Andariego Coffee Roasters, enero 2027. Queda programado: se muestra y se puede canjear desde el 2 de enero.
-- El local no puede canjear hasta que se le ponga contraseña en Admin -> Beneficios -> Locales.
-- ---------------------------------------------------------------------------------------------------------
insert into public.partner_venues (name, address, instagram, maps_url, hours)
select 'Andariego Coffee Roasters', 'Franklin 741, Santiago', 'andariegocoffee.cl', 'https://share.google/A5Rhq5ujGFkkdzAEy',
  '{"2":["09:30","16:30"],"3":["09:30","18:00"],"4":["09:30","18:00"],"5":["09:30","18:00"],"6":["10:00","19:30"],"7":["10:00","19:30"]}'::jsonb
where not exists (select 1 from public.partner_venues where name = 'Andariego Coffee Roasters');

insert into public.benefits (slug, name, description, items, active, starts_on, ends_on, visible_from)
values (
  'andariego-enero-2027', 'Café gratis', '1 café a elección: espresso, americano, cappuccino o flat white',
  '{Espresso,Americano,Cappuccino,"Flat white"}', true, '2027-01-02', '2027-01-31', '2027-01-02'
)
on conflict (slug) do nothing;

insert into public.benefit_venues (benefit_id, venue_id)
select b.id, v.id from public.benefits b, public.partner_venues v
where b.slug = 'andariego-enero-2027' and v.name = 'Andariego Coffee Roasters'
on conflict do nothing;

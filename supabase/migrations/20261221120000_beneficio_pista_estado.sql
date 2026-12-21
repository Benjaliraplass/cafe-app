-- Café gratis: la pista de Inicio y Perfil (my_benefit_hint) trae además el estado del usuario (2026-12-21).
--
-- La tarjeta de Inicio y la fila de Perfil cambian de texto según el estado: "Canjea aquí tu café gratis",
-- "Ya usaste tu café de diciembre", "Tu café gratis parte el martes 22" o "Beneficio bloqueado".
-- Sigue siendo barata: solo la tabla local (sin Ventipay en vivo). Un suscriptor nuevo que todavía no llegó
-- por la sincronización aparece como no_subscription aquí; Mi café (Edge Function `benefit`) lo corrige en vivo.
-- Se mantienen benefit_active y subscriber para el frontend anterior.

drop function if exists public.my_benefit_hint();

create function public.my_benefit_hint()
returns table (
  benefit_active boolean,
  subscriber boolean,
  state text,        -- benefit_evaluate(): available | redeemed | not_today | no_subscription | inactive_subscription | unavailable
  next_date date,    -- con not_today
  period text,       -- YYYY-MM en Santiago
  venue text,        -- nombre del primer local activo del beneficio
  venues integer     -- cantidad de locales activos
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_benefit uuid;
  v_eval record;
begin
  select b.id into v_benefit from public.benefits b where b.active order by b.created_at limit 1;
  benefit_active := v_benefit is not null;
  subscriber := exists (
    select 1 from auth.users u
    join public.ventipay_subscribers s on s.email = lower(btrim(u.email))
    where u.id = v_uid and s.status = 'active'
  );
  if v_benefit is not null and v_uid is not null then
    select * into v_eval from public.benefit_evaluate(v_uid, v_benefit);
    state := v_eval.state;
    next_date := v_eval.next_date;
    period := v_eval.period;
    select min(v.name), count(*)::integer into venue, venues
    from public.benefit_venues bv
    join public.partner_venues v on v.id = bv.venue_id
    where bv.benefit_id = v_benefit and v.active;
  end if;
  return next;
end;
$$;

revoke execute on function public.my_benefit_hint() from public, anon;
grant execute on function public.my_benefit_hint() to authenticated;

-- Pruebas de varios beneficios (migración 20261228150000_beneficios_varios.sql).
-- Corren dentro de una transacción y se deshacen al final: no dejan datos.

begin;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_a uuid;       -- Andariego (el real, creado por la migración)
  v_b uuid;       -- segundo beneficio de prueba, todo el año
  v_venue_a uuid;
  v_venue_b uuid;
  v_sess_a uuid;
  v_sess_b uuid;
  v_check uuid;
  v_r record;
  v_j jsonb;
  t_ene_01 timestamptz := '2027-01-01 23:59:00-03';
  t_ene_02 timestamptz := '2027-01-02 00:01:00-03';
  t_ene_31 timestamptz := '2027-01-31 23:59:00-03';
  t_feb_01 timestamptz := '2027-02-01 00:01:00-03';
begin
  -- Aísla la prueba de los demás beneficios que existan
  update public.benefits set active = false where slug <> 'andariego-enero-2027';
  select id into v_a from public.benefits where slug = 'andariego-enero-2027';
  select venue_id into v_venue_a from public.benefit_venues where benefit_id = v_a;
  assert v_a is not null and v_venue_a is not null, 'la migración crea el beneficio y su local';

  insert into auth.users (id, email, aud, role) values
    (v_user, 'prueba.varios@dripo.test', 'authenticated', 'authenticated'),
    (v_other, 'prueba.varios.sinsub@dripo.test', 'authenticated', 'authenticated');
  insert into public.ventipay_subscribers (email, status, first_name) values ('prueba.varios@dripo.test', 'active', 'Ana');

  -- 1. Programado: invisible y no canjeable hasta el 2 de enero
  assert public.benefits_for_user(v_user, t_ene_01) = '[]'::jsonb, 'el 1 de enero todavía no se ve';
  assert (select e.state from public.benefit_evaluate(v_user, v_a, t_ene_01) e) = 'unavailable', 'el 1 de enero no se canjea';
  v_j := public.benefits_for_user(v_user, t_ene_02);
  assert jsonb_array_length(v_j) = 1 and v_j -> 0 ->> 'state' = 'available', 'el 2 de enero 00:01 queda disponible solo';
  assert jsonb_array_length(v_j -> 0 -> 'items') = 4, 'cuatro cafés a elección';
  assert v_j -> 0 -> 'venues' -> 0 ->> 'name' = 'Andariego Coffee Roasters', 'trae el local';
  assert (v_j -> 0 -> 'venues' -> 0 -> 'hours' ->> '1') is null, 'lunes cerrado';
  assert v_j -> 0 -> 'venues' -> 0 -> 'hours' -> '2' ->> 1 = '16:30', 'martes hasta las 16:30';

  -- 2. Término inclusivo: 31 de enero sí, 1 de febrero no
  assert public.benefits_for_user(v_user, t_ene_31) -> 0 ->> 'state' = 'available', '31 de enero 23:59 aplica';
  assert public.benefits_for_user(v_user, t_feb_01) = '[]'::jsonb, 'el 1 de febrero desaparece';

  -- 3. Sin suscripción: se ve, pero bloqueado
  assert public.benefits_for_user(v_other, t_ene_02) -> 0 ->> 'state' = 'no_subscription', 'sin suscripción: bloqueado';
  assert public.benefits_for_user(null, t_ene_02) = '[]'::jsonb, 'sin usuario: nada';

  -- 4. Anunciado antes de partir (visible_from vacío): se ve como próximo
  update public.benefits set visible_from = null where id = v_a;
  v_j := public.benefits_for_user(v_user, t_ene_01);
  assert v_j -> 0 ->> 'state' = 'not_today' and v_j -> 0 ->> 'next_date' = '2027-01-02', 'anunciado: parte el 2 de enero';

  -- 5. Dos beneficios a la vez: cupos y locales independientes
  insert into public.partner_venues (name) values ('Local B') returning id into v_venue_b;
  insert into public.benefits (slug, name, active) values ('prueba-b', 'Prueba B', true) returning id into v_b;
  insert into public.benefit_venues values (v_b, v_venue_b);
  insert into public.venue_sessions (venue_id, token_hash) values (v_venue_a, 'hash-a') returning id into v_sess_a;
  insert into public.venue_sessions (venue_id, token_hash) values (v_venue_b, 'hash-b') returning id into v_sess_b;

  v_j := public.benefits_for_user(v_user, t_ene_01);
  assert v_j -> 0 ->> 'slug' = 'prueba-b', 'los que ya partieron van antes que los próximos';
  v_j := public.benefits_for_user(v_user, t_ene_02);
  assert jsonb_array_length(v_j) = 2 and v_j -> 0 ->> 'slug' = 'andariego-enero-2027', 'primero el que termina antes';

  select * into v_r from public.benefit_check(v_user, v_a, v_venue_b, v_sess_b, t_ene_02);
  assert v_r.result = 'wrong_venue', 'el código de Andariego no sirve en el otro local';
  select * into v_r from public.benefit_check(v_user, v_a, v_venue_a, v_sess_a, t_ene_02);
  assert v_r.result = 'ok' and v_r.description like '%flat white%', 'verde y el barista ve qué puede entregar';
  v_check := v_r.check_id;
  assert (select r.result from public.benefit_redeem(v_check, v_sess_a, t_ene_02) r) = 'ok', 'canje en Andariego';

  -- 6. Usado: Andariego termina en enero (no vuelve), el otro sigue disponible
  select * into v_r from public.benefit_evaluate(v_user, v_a, t_ene_02 + interval '1 day');
  assert v_r.state = 'redeemed' and v_r.next_date is null, 'usado y no vuelve: termina el 31 de enero';
  assert (select e.state from public.benefit_evaluate(v_user, v_b, t_ene_02 + interval '1 day') e) = 'available', 'el otro no se gasta';
  select * into v_r from public.benefit_check(v_user, v_b, v_venue_b, v_sess_b, t_ene_02);
  perform public.benefit_redeem(v_r.check_id, v_sess_b, t_ene_02);
  select * into v_r from public.benefit_evaluate(v_user, v_b, t_ene_02 + interval '1 day');
  assert v_r.state = 'redeemed' and v_r.next_date = '2027-02-01', 'sin término: vuelve el 1 de febrero';
  assert (select r.result from public.benefit_check(v_user, v_a, v_venue_a, v_sess_a, t_ene_31) r) = 'redeemed', 'un solo café en todo enero';

  -- 7. Local inactivo no aparece ni canjea
  update public.partner_venues set active = false where id = v_venue_b;
  assert (select jsonb_array_length(x -> 'venues') from jsonb_array_elements(public.benefits_for_user(v_user, t_ene_31)) x where x ->> 'slug' = 'prueba-b') = 0,
    'un local inactivo no se muestra';

  -- 8. Permisos: la app solo puede llamar a las funciones sobre el propio usuario
  assert not has_function_privilege('authenticated', 'public.benefits_for_user(uuid, timestamptz)', 'execute'), 'benefits_for_user es interna';
  assert not has_function_privilege('authenticated', 'public.benefit_evaluate(uuid, uuid, timestamptz)', 'execute'), 'benefit_evaluate es interna';
  assert not has_function_privilege('anon', 'public.my_benefits()', 'execute'), 'my_benefits exige sesión';
  assert has_function_privilege('authenticated', 'public.my_benefits()', 'execute'), 'my_benefits con sesión';

  raise notice 'beneficios_varios_test: todas las pruebas pasaron';
end;
$$;

rollback;

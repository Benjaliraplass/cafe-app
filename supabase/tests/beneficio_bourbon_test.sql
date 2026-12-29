-- Pruebas de Andariego y Bourbon a la vez (migración 20261229120000_beneficio_bourbon.sql).
-- Corren dentro de una transacción y se deshacen al final: no dejan datos.

begin;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_a uuid;
  v_b uuid;
  v_venue_a uuid;
  v_venue_b uuid;
  v_sess_b uuid;
  v_r record;
  v_j jsonb;
  t_ene_01 timestamptz := '2027-01-01 23:59:00-03';
  t_ene_02 timestamptz := '2027-01-02 00:01:00-03';
  t_ene_31 timestamptz := '2027-01-31 23:59:00-03';
  t_feb_01 timestamptz := '2027-02-01 00:01:00-03';
begin
  update public.benefits set active = false where slug not in ('andariego-enero-2027', 'bourbon-enero-2027');
  select b.id, bv.venue_id into v_a, v_venue_a from public.benefits b join public.benefit_venues bv on bv.benefit_id = b.id where b.slug = 'andariego-enero-2027';
  select b.id, bv.venue_id into v_b, v_venue_b from public.benefits b join public.benefit_venues bv on bv.benefit_id = b.id where b.slug = 'bourbon-enero-2027';
  assert v_b is not null and v_venue_b is not null and v_venue_a <> v_venue_b, 'cada beneficio con su local';

  insert into auth.users (id, email, aud, role) values (v_user, 'prueba.bourbon@dripo.test', 'authenticated', 'authenticated');
  insert into public.ventipay_subscribers (email, status, first_name) values ('prueba.bourbon@dripo.test', 'active', 'Ana');
  insert into public.venue_sessions (venue_id, token_hash) values (v_venue_b, 'hash-bourbon') returning id into v_sess_b;

  assert public.benefits_for_user(v_user, t_ene_01) = '[]'::jsonb, 'el 1 de enero no se ve ninguno';
  v_j := public.benefits_for_user(v_user, t_ene_02);
  assert (select count(*) from jsonb_array_elements(v_j) x where x ->> 'state' = 'available') = 2, 'el 2 de enero hay dos disponibles';
  assert (select count(*) from jsonb_array_elements(public.benefits_for_user(v_user, t_ene_31)) x where x ->> 'state' = 'available') = 2, 'el 31 de enero aplican los dos';
  assert public.benefits_for_user(v_user, t_feb_01) = '[]'::jsonb, 'el 1 de febrero desaparecen';

  select x into v_j from jsonb_array_elements(v_j) x where x ->> 'slug' = 'bourbon-enero-2027';
  assert jsonb_array_length(v_j -> 'items') = 4, 'cuatro cafés a elección';
  assert v_j -> 'venues' -> 0 -> 'hours' -> '6' ->> 1 = '20:30', 'sábado hasta las 20:30';
  assert (v_j -> 'venues' -> 0 -> 'hours' ->> '7') is null, 'domingo cerrado';

  assert (select r.result from public.benefit_check(v_user, v_a, v_venue_b, v_sess_b, t_ene_02) r) = 'wrong_venue', 'el código de Andariego no sirve en Bourbon';
  select * into v_r from public.benefit_check(v_user, v_b, v_venue_b, v_sess_b, t_ene_02);
  assert v_r.result = 'ok', 'verde en Bourbon';
  assert (select r.result from public.benefit_redeem(v_r.check_id, v_sess_b, t_ene_02) r) = 'ok', 'canje en Bourbon';
  assert (select r.result from public.benefit_check(v_user, v_b, v_venue_b, v_sess_b, t_ene_31) r) = 'redeemed', 'un solo café en Bourbon en todo enero';
  assert (select e.state from public.benefit_evaluate(v_user, v_a, t_ene_31) e) = 'available', 'el de Andariego no se gasta';

  raise notice 'beneficio_bourbon_test: todas las pruebas pasaron';
end;
$$;

rollback;

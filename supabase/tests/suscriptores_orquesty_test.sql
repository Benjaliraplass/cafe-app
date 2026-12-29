-- Pruebas de suscriptores de Orquesty (migración 20261229170000). Todo se deshace al final: no dejan datos.

begin;

do $$
declare
  v_new uuid := gen_random_uuid();
  v_both uuid := gen_random_uuid();
  v_b uuid;
  v_r jsonb;
  t_compra timestamptz := '2026-12-28 18:00:00-03';
  t_uso timestamptz := '2027-01-10 12:00:00-03';
begin
  insert into public.benefits (slug, name, active) values ('prueba-orquesty', 'Prueba', true) returning id into v_b;
  insert into auth.users (id, email, aud, role) values
    (v_new, 'prueba.orquesty@dripo.test', 'authenticated', 'authenticated'),
    (v_both, 'prueba.ambos@dripo.test', 'authenticated', 'authenticated');
  -- Lo que deja la consulta en vivo a Ventipay cuando no encuentra al suscriptor nuevo
  insert into public.ventipay_subscribers (email, status, source) values
    ('prueba.orquesty@dripo.test', 'none', 'live'), ('prueba.ambos@dripo.test', 'canceled', 'live');

  assert (select state from public.benefit_evaluate(v_new, v_b, t_uso)) = 'no_subscription', 'antes de comprar: bloqueado';

  v_r := public.orquesty_apply(jsonb_build_array(
    jsonb_build_object('order_id', 't1', 'order_name', '#T1', 'email', ' Prueba.Orquesty@dripo.test ', 'placed_at', t_compra),
    jsonb_build_object('order_id', 't2', 'order_name', '#T2', 'email', 'prueba.ambos@dripo.test', 'placed_at', t_compra)));
  assert (v_r ->> 'orders')::int = 2, 'guarda dos pedidos';
  assert (select state from public.benefit_evaluate(v_new, v_b, t_uso)) = 'available', 'Orquesty activo: puede canjear';
  assert (select state from public.benefit_evaluate(v_both, v_b, t_uso)) = 'available', 'canceló Ventipay y pasó a Orquesty: puede';
  assert exists (select 1 from public.allowlist where email = 'prueba.orquesty@dripo.test' and source = 'orquesty'), 'puede crear cuenta';

  -- Vence sin renovación y vuelve con el pedido siguiente
  assert public.subscription_status('prueba.orquesty@dripo.test', t_compra + interval '34 days') = 'active', 'día 34: activo';
  assert public.subscription_status('prueba.orquesty@dripo.test', t_compra + interval '36 days') = 'none', 'día 36 sin renovar: no';
  perform public.orquesty_apply(jsonb_build_array(jsonb_build_object(
    'order_id', 't3', 'email', 'prueba.orquesty@dripo.test', 'placed_at', t_compra + interval '31 days')));
  assert public.subscription_status('prueba.orquesty@dripo.test', t_compra + interval '36 days') = 'active', 'renovó: activo';

  -- Anulado: deja de contar, aunque el evento de compra se vuelva a leer después
  perform public.orquesty_apply(jsonb_build_array(
    jsonb_build_object('order_id', 't2', 'email', 'prueba.ambos@dripo.test', 'placed_at', t_compra),
    jsonb_build_object('order_id', 't2', 'email', 'prueba.ambos@dripo.test', 'placed_at', t_compra, 'cancelled_at', t_compra)));
  perform public.orquesty_apply(jsonb_build_array(
    jsonb_build_object('order_id', 't2', 'email', 'prueba.ambos@dripo.test', 'placed_at', t_compra)));
  assert (select state from public.benefit_evaluate(v_both, v_b, t_uso)) = 'inactive_subscription', 'pedido anulado: bloqueado';

  -- Ventipay sigue igual y nadie llega a la tabla desde la app
  update public.ventipay_subscribers set status = 'active' where email = 'prueba.ambos@dripo.test';
  assert (select state from public.benefit_evaluate(v_both, v_b, t_uso)) = 'available', 'activo en Ventipay: puede';
  assert not has_table_privilege('authenticated', 'public.orquesty_orders', 'select'), 'tabla cerrada';
  assert not has_function_privilege('authenticated', 'public.orquesty_apply(jsonb)', 'execute'), 'función cerrada';
  assert not has_function_privilege('anon', 'public.subscription_status(text, timestamptz)', 'execute'), 'función cerrada';
end $$;

rollback;

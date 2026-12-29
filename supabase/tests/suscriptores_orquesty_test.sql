-- Pruebas de suscriptores de Orquesty (migraciones 20261229170000 y 20261229180000). Todo se deshace al final: no dejan datos.

begin;

do $$
declare
  v_new uuid := gen_random_uuid();
  v_both uuid := gen_random_uuid();
  v_b uuid;
  v_r jsonb;
begin
  delete from public.orquesty_subscribers;
  insert into public.benefits (slug, name, active) values ('prueba-orquesty', 'Prueba', true) returning id into v_b;
  insert into auth.users (id, email, aud, role) values
    (v_new, 'prueba.orquesty@dripo.test', 'authenticated', 'authenticated'),
    (v_both, 'prueba.ambos@dripo.test', 'authenticated', 'authenticated');
  -- Lo que deja la consulta en vivo a Ventipay cuando no encuentra al suscriptor nuevo
  insert into public.ventipay_subscribers (email, status, source) values
    ('prueba.orquesty@dripo.test', 'none', 'live'), ('prueba.ambos@dripo.test', 'canceled', 'live');

  assert (select state from public.benefit_evaluate(v_new, v_b)) = 'no_subscription', 'antes de comprar: bloqueado';

  v_r := public.orquesty_apply(array[' Prueba.Orquesty@dripo.test ', 'prueba.orquesty@dripo.test', 'prueba.ambos@dripo.test', '', null]);
  assert (v_r ->> 'active')::int = 2, 'normaliza y no repite';
  assert (select state from public.benefit_evaluate(v_new, v_b)) = 'available', 'Orquesty activo: puede canjear';
  assert (select state from public.benefit_evaluate(v_both, v_b)) = 'available', 'canceló Ventipay y pasó a Orquesty: puede';
  assert exists (select 1 from public.allowlist where email = 'prueba.orquesty@dripo.test' and source = 'orquesty'), 'puede crear cuenta';

  -- Lista vacía o a medias: no se bloquea a nadie
  perform public.orquesty_apply('{}');
  assert public.orquesty_active('prueba.ambos@dripo.test'), 'lista vacía: todo sigue igual';

  -- Deja de venir (anuló o no renovó) y después vuelve
  v_r := public.orquesty_apply(array['prueba.orquesty@dripo.test']);
  assert (v_r ->> 'demoted')::int = 1, 'uno deja de estar activo';
  assert (select state from public.benefit_evaluate(v_both, v_b)) = 'inactive_subscription', 'ya no viene: bloqueado';
  perform public.orquesty_apply(array['prueba.orquesty@dripo.test', 'prueba.ambos@dripo.test']);
  assert (select state from public.benefit_evaluate(v_both, v_b)) = 'available', 'volvió: puede';

  -- Ventipay sigue igual y nadie llega a la tabla desde la app
  perform public.orquesty_apply(array['prueba.orquesty@dripo.test']);
  update public.ventipay_subscribers set status = 'active' where email = 'prueba.ambos@dripo.test';
  assert (select state from public.benefit_evaluate(v_both, v_b)) = 'available', 'activo en Ventipay: puede';

  -- Aviso directo de una orden pagada: entra al momento y la lista de esa hora, si aún no lo trae, no lo saca
  v_r := public.orquesty_add(array[' Prueba.Nuevo@dripo.test ']);
  assert (v_r ->> 'added')::int = 1 and public.orquesty_active('prueba.nuevo@dripo.test'), 'entra al momento';
  assert public.orquesty_active('prueba.orquesty@dripo.test'), 'el aviso directo no toca a los demás';
  assert exists (select 1 from public.allowlist where email = 'prueba.nuevo@dripo.test'), 'puede crear cuenta';
  perform public.orquesty_apply(array['prueba.orquesty@dripo.test']);
  assert public.orquesty_active('prueba.nuevo@dripo.test'), 'dentro de las 2 horas: sigue activo';
  update public.orquesty_subscribers set direct_at = now() - interval '3 hours' where email = 'prueba.nuevo@dripo.test';
  perform public.orquesty_apply(array['prueba.orquesty@dripo.test']);
  assert not public.orquesty_active('prueba.nuevo@dripo.test'), 'pasadas las 2 horas manda la lista completa';
  assert not has_function_privilege('authenticated', 'public.orquesty_add(text[])', 'execute'), 'función cerrada';
  assert not has_table_privilege('authenticated', 'public.orquesty_subscribers', 'select'), 'tabla cerrada';
  assert not has_function_privilege('authenticated', 'public.orquesty_apply(text[])', 'execute'), 'función cerrada';
  assert not has_function_privilege('anon', 'public.subscription_status(text)', 'execute'), 'función cerrada';
  raise notice 'suscriptores_orquesty_test: todas las pruebas pasaron';
end $$;

rollback;

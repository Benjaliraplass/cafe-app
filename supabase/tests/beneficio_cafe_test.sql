-- Pruebas del beneficio "Café gratis" (migración 20261209120000_beneficio_cafe.sql).
-- Corren dentro de una transacción y se deshacen al final: no dejan datos.
-- Uso: con la migración aplicada, ejecutar todo el archivo (editor SQL de Supabase o MCP execute_sql).
-- Cada `assert` que falla aborta con su mensaje; si todo pasa, el resultado es el NOTICE final.
--
-- Calendario usado: dic 2026 parte en martes (sáb 5, dom 6, mié 2/9/16/23/30); nov 2026 parte en domingo.
-- Chile continental en diciembre está en horario de verano (UTC-3).

begin;

do $$
declare
  v_user uuid := gen_random_uuid();
  v_user2 uuid := gen_random_uuid();
  v_benefit uuid;
  v_venue uuid;
  v_venue2 uuid;
  v_session uuid;
  v_r record;
  v_check uuid;
  v_check2 uuid;
  v_red uuid;
  v_n int;
  v_status text;
  -- Momentos en Santiago
  t_dic_31_2350 timestamptz := '2026-12-31 23:50:00-03';
  t_ene_01_0005 timestamptz := '2027-01-01 00:05:00-03';
begin
  ------------------------------------------------------------------------------------------------------
  -- 1. Regla de días (pura)
  ------------------------------------------------------------------------------------------------------
  assert public.benefit_rule_allows('2026-12-10', '{}', '{}'), 'regla vacía = todos los días';
  assert public.benefit_rule_allows('2026-12-09', '{3}', '{}'), 'solo miércoles: mié 9 aplica';
  assert not public.benefit_rule_allows('2026-12-10', '{3}', '{}'), 'solo miércoles: jue 10 no aplica';

  -- Primer fin de semana = sábado y domingo, ocurrencia 1
  assert public.benefit_rule_allows('2026-12-05', '{6,7}', '{1}'), 'primer fin de semana: sáb 5 dic';
  assert public.benefit_rule_allows('2026-12-06', '{6,7}', '{1}'), 'primer fin de semana: dom 6 dic';
  assert not public.benefit_rule_allows('2026-12-12', '{6,7}', '{1}'), 'primer fin de semana: sáb 12 no';
  assert not public.benefit_rule_allows('2026-12-13', '{6,7}', '{1}'), 'primer fin de semana: dom 13 no';
  assert not public.benefit_rule_allows('2026-12-04', '{6,7}', '{1}'), 'primer fin de semana: vie 4 no';
  -- Borde: noviembre 2026 parte en domingo -> el primer domingo es el 1 y el primer sábado el 7
  assert public.benefit_rule_allows('2026-11-01', '{6,7}', '{1}'), 'nov: dom 1 es el primer domingo';
  assert public.benefit_rule_allows('2026-11-07', '{6,7}', '{1}'), 'nov: sáb 7 es el primer sábado';
  assert not public.benefit_rule_allows('2026-11-08', '{6,7}', '{1}'), 'nov: dom 8 es el segundo domingo';

  -- Ocurrencias
  assert public.benefit_rule_allows('2026-12-02', '{3}', '{1}'), 'primer miércoles = 2 dic';
  assert not public.benefit_rule_allows('2026-12-09', '{3}', '{1}'), 'mié 9 es el segundo';
  assert public.benefit_rule_allows('2026-12-30', '{3}', '{5}'), 'quinto miércoles = 30 dic (días 29-31)';
  assert not public.benefit_rule_allows('2026-12-23', '{3}', '{5}'), 'mié 23 es el cuarto';
  assert public.benefit_rule_allows('2026-12-07', '{}', '{1}'), 'ocurrencia 1 sin días = días 1 al 7';
  assert not public.benefit_rule_allows('2026-12-08', '{}', '{1}'), 'ocurrencia 1 sin días: el 8 no';

  -- Fechas de inicio y término (inclusivas)
  assert not public.benefit_rule_allows('2026-12-09', '{}', '{}', '2026-12-10', null), 'antes del inicio';
  assert public.benefit_rule_allows('2026-12-10', '{}', '{}', '2026-12-10', '2026-12-20'), 'día de inicio';
  assert public.benefit_rule_allows('2026-12-20', '{}', '{}', '2026-12-10', '2026-12-20'), 'día de término';
  assert not public.benefit_rule_allows('2026-12-21', '{}', '{}', '2026-12-10', '2026-12-20'), 'después del término';

  -- Vista previa (próximos 2 meses desde el 1 de diciembre): miércoles de dic (5) + ene (4)
  select count(*) into v_n from public.benefit_rule_dates('2026-12-01', 62, '{3}', '{}');
  assert v_n = 9, format('miércoles en dic+ene: esperado 9, fue %s', v_n);
  select count(*) into v_n from public.benefit_rule_dates('2026-12-01', 62, '{6,7}', '{1}');
  assert v_n = 4, format('primer fin de semana en dic+ene: esperado 4, fue %s', v_n);

  ------------------------------------------------------------------------------------------------------
  -- 2. Mes y día en America/Santiago (noche del último día del mes)
  ------------------------------------------------------------------------------------------------------
  assert public.benefit_period('2026-12-31 23:59:59-03') = '2026-12', '31 dic 23:59 Santiago es diciembre';
  assert public.benefit_period('2027-01-01 02:30:00+00') = '2026-12', '02:30 UTC del 1 ene = 23:30 del 31 dic en Santiago';
  assert public.benefit_period('2027-01-01 03:00:00+00') = '2027-01', '03:00 UTC del 1 ene = 00:00 del 1 ene en Santiago';
  assert public.santiago_date('2026-12-10 02:30:00+00') = '2026-12-09', 'jue 02:30 UTC = mié 23:30 en Santiago';

  ------------------------------------------------------------------------------------------------------
  -- 3. Datos de prueba
  ------------------------------------------------------------------------------------------------------
  insert into auth.users (id, email, aud, role) values
    (v_user, 'prueba.beneficio@dripo.test', 'authenticated', 'authenticated'),
    (v_user2, 'Prueba.Sin.Sub@Dripo.test', 'authenticated', 'authenticated');
  insert into public.ventipay_subscribers (email, status, first_name, last_name)
  values ('prueba.beneficio@dripo.test', 'active', 'Ana', 'Pérez');

  insert into public.benefits (slug, name, description, active)
  values ('prueba-beneficio', 'Prueba', '1 café en base a espresso', true) returning id into v_benefit;
  insert into public.partner_venues (name, address) values ('Local prueba', 'Calle 1') returning id into v_venue;
  insert into public.partner_venues (name, address) values ('Local no asociado', null) returning id into v_venue2;
  insert into public.benefit_venues (benefit_id, venue_id) values (v_benefit, v_venue);
  insert into public.venue_sessions (venue_id, token_hash) values (v_venue, 'hash-prueba') returning id into v_session;

  ------------------------------------------------------------------------------------------------------
  -- 4. Estados de suscripción
  ------------------------------------------------------------------------------------------------------
  select * into v_r from public.benefit_evaluate(v_user2, v_benefit, t_dic_31_2350);
  assert v_r.state = 'no_subscription', 'correo sin fila en Ventipay = sin suscripción';

  insert into public.ventipay_subscribers (email, status) values ('prueba.sin.sub@dripo.test', 'none');
  select * into v_r from public.benefit_evaluate(v_user2, v_benefit, t_dic_31_2350);
  assert v_r.state = 'no_subscription', 'status none = sin suscripción (y el correo con mayúsculas se normaliza)';

  update public.ventipay_subscribers set status = 'unpaid' where email = 'prueba.sin.sub@dripo.test';
  select * into v_r from public.benefit_evaluate(v_user2, v_benefit, t_dic_31_2350);
  assert v_r.state = 'inactive_subscription', 'unpaid = suscripción no activa';
  foreach v_status in array array['past_due', 'suspended', 'canceled', 'incomplete', 'stale'] loop
    update public.ventipay_subscribers set status = v_status where email = 'prueba.sin.sub@dripo.test';
    assert (select e.state from public.benefit_evaluate(v_user2, v_benefit, t_dic_31_2350) e) = 'inactive_subscription',
      format('%s debe ser suscripción no activa', v_status);
  end loop;

  select * into v_r from public.benefit_check(v_user2, v_benefit, v_venue, v_session, t_dic_31_2350);
  assert v_r.result = 'inactive_subscription' and v_r.check_id is null, 'el barista ve rojo con suscripción no activa';

  ------------------------------------------------------------------------------------------------------
  -- 5. Límite mensual
  ------------------------------------------------------------------------------------------------------
  select * into v_r from public.benefit_evaluate(v_user, v_benefit, t_dic_31_2350);
  assert v_r.state = 'available', format('activo sin canje: esperado available, fue %s', v_r.state);

  -- Escanear no canjea
  select * into v_r from public.benefit_check(v_user, v_benefit, v_venue, v_session, t_dic_31_2350);
  assert v_r.result = 'ok' and v_r.check_id is not null, 'verde al escanear';
  -- El perfil quedó con la parte del correo antes de la @ como nombre (handle_new_user): se descarta
  assert v_r.display_name = 'Ana P.', format('nombre para el barista: %s', v_r.display_name);
  update public.profiles set display_name = 'Ana María' where id = v_user;
  assert public.benefit_display_name(v_user) = 'Ana María', 'nombre del perfil cuando es un nombre real';
  delete from public.ventipay_subscribers where email = 'prueba.sin.sub@dripo.test';
  assert public.benefit_display_name(v_user2) = 'Cliente Tostado Club', 'sin nombre: genérico, nunca el correo';
  v_check := v_r.check_id;
  assert (select count(*) from public.benefit_redemptions where user_id = v_user) = 0, 'escanear no canjea';

  -- Confirmar 1 minuto después (aunque el QR ya habría vencido, la verificación dura 3 minutos)
  select * into v_r from public.benefit_redeem(v_check, v_session, t_dic_31_2350 + interval '1 minute');
  assert v_r.result = 'ok', format('canje: esperado ok, fue %s', v_r.result);
  v_red := v_r.redemption_id;
  assert (select period from public.benefit_redemptions where id = v_red) = '2026-12', 'el canje queda en diciembre';

  -- Doble toque en "Entregar café": devuelve el mismo canje, no crea otro
  select * into v_r from public.benefit_redeem(v_check, v_session, t_dic_31_2350 + interval '2 minutes');
  assert v_r.result = 'ok' and v_r.redemption_id = v_red, 'confirmar dos veces la misma verificación es idempotente';

  -- Mismo mes: rojo "ya canjeó"
  select * into v_r from public.benefit_check(v_user, v_benefit, v_venue, v_session, t_dic_31_2350 + interval '5 minutes');
  assert v_r.result = 'redeemed', 'segunda vez en el mes: ya canjeó';
  select * into v_r from public.benefit_evaluate(v_user, v_benefit, t_dic_31_2350 + interval '5 minutes');
  assert v_r.state = 'redeemed', 'Mi café muestra ya canjeado';

  -- 02:59 UTC del 1 ene sigue siendo 31 dic en Santiago
  select * into v_r from public.benefit_evaluate(v_user, v_benefit, '2027-01-01 02:59:00+00');
  assert v_r.state = 'redeemed', '23:59 del 31 dic en Santiago sigue siendo diciembre';

  -- Día 1 del mes siguiente (hora de Santiago): vuelve a verde
  select * into v_r from public.benefit_check(v_user, v_benefit, v_venue, v_session, t_ene_01_0005);
  assert v_r.result = 'ok', format('1 de enero 00:05 Santiago: esperado ok, fue %s', v_r.result);
  v_check2 := v_r.check_id;

  -- Verificación vencida (más de 3 minutos sin confirmar)
  select * into v_r from public.benefit_redeem(v_check2, v_session, t_ene_01_0005 + interval '4 minutes');
  assert v_r.result = 'check_expired', format('verificación vencida: fue %s', v_r.result);

  -- Dos verificaciones vivas del mismo cliente (dos escaneos): solo una se canjea
  select check_id into v_check from public.benefit_check(v_user, v_benefit, v_venue, v_session, t_ene_01_0005 + interval '5 minutes');
  select check_id into v_check2 from public.benefit_check(v_user, v_benefit, v_venue, v_session, t_ene_01_0005 + interval '5 minutes');
  assert v_check is not null and v_check2 is not null and v_check <> v_check2, 'dos verdes en paralelo';
  select * into v_r from public.benefit_redeem(v_check, v_session, t_ene_01_0005 + interval '6 minutes');
  assert v_r.result = 'ok', 'primera confirmación entra';
  select * into v_r from public.benefit_redeem(v_check2, v_session, t_ene_01_0005 + interval '6 minutes');
  assert v_r.result = 'redeemed', 'segunda confirmación del mismo mes se rechaza';
  select count(*) into v_n from public.benefit_redemptions where user_id = v_user and period = '2027-01' and voided_at is null;
  assert v_n = 1, format('un solo canje vigente en enero, hubo %s', v_n);

  -- El índice único impide el doble canje aunque se salte la función
  begin
    insert into public.benefit_redemptions (benefit_id, user_id, venue_id, period)
    values (v_benefit, v_user, v_venue, '2027-01');
    raise exception 'el índice único debió rechazar el segundo canje de enero';
  exception when unique_violation then
    null;
  end;

  -- Anular libera el mes
  update public.benefit_redemptions set voided_at = now(), void_reason = 'prueba' where id = v_red;
  select * into v_r from public.benefit_evaluate(v_user, v_benefit, t_dic_31_2350 + interval '6 minutes');
  assert v_r.state = 'available', 'canje anulado libera diciembre';

  ------------------------------------------------------------------------------------------------------
  -- 6. Hoy no aplica, beneficio apagado, local no asociado, sesión cerrada
  ------------------------------------------------------------------------------------------------------
  update public.benefits set weekdays = '{3}' where id = v_benefit; -- solo miércoles
  select * into v_r from public.benefit_evaluate(v_user, v_benefit, '2026-12-10 12:00:00-03'); -- jueves
  assert v_r.state = 'not_today', 'jueves con regla solo miércoles';
  assert v_r.next_date = '2026-12-16', format('próximo miércoles: %s', v_r.next_date);
  -- Miércoles 23:30 en Santiago (jueves en UTC) sí aplica
  select * into v_r from public.benefit_evaluate(v_user, v_benefit, '2026-12-10 02:30:00+00');
  assert v_r.state = 'available', 'mié 23:30 Santiago aplica aunque en UTC sea jueves';

  -- Una verificación de un día válido no se puede confirmar si al confirmar ya no aplica
  select check_id into v_check from public.benefit_check(v_user, v_benefit, v_venue, v_session, '2026-12-10 02:58:00+00');
  select * into v_r from public.benefit_redeem(v_check, v_session, '2026-12-10 03:00:30+00');
  assert v_r.result = 'not_today', format('pasada la medianoche al confirmar: fue %s', v_r.result);

  update public.benefits set weekdays = '{}', starts_on = '2027-02-01' where id = v_benefit;
  select * into v_r from public.benefit_evaluate(v_user, v_benefit, '2026-12-10 12:00:00-03');
  assert v_r.state = 'not_today' and v_r.next_date = '2027-02-01', 'antes del inicio: vuelve a aplicar el día de inicio';
  update public.benefits set starts_on = null, ends_on = '2026-12-01' where id = v_benefit;
  select * into v_r from public.benefit_evaluate(v_user, v_benefit, '2026-12-10 12:00:00-03');
  assert v_r.state = 'unavailable', 'después del término: no disponible';
  update public.benefits set ends_on = null, active = false where id = v_benefit;
  select * into v_r from public.benefit_evaluate(v_user, v_benefit, '2026-12-10 12:00:00-03');
  assert v_r.state = 'unavailable', 'beneficio apagado: no disponible';
  update public.benefits set active = true where id = v_benefit;

  select * into v_r from public.benefit_check(v_user, v_benefit, v_venue2, v_session, '2026-12-10 12:00:00-03');
  assert v_r.result = 'wrong_venue', 'local que no participa del beneficio';

  select check_id into v_check from public.benefit_check(v_user, v_benefit, v_venue, v_session, '2026-12-10 12:00:00-03');
  update public.venue_sessions set revoked_at = now() where id = v_session;
  select * into v_r from public.benefit_redeem(v_check, v_session, '2026-12-10 12:01:00-03');
  assert v_r.result = 'session_invalid', 'sin sesión del local no se canjea';
  select * into v_r from public.benefit_redeem(v_check, gen_random_uuid(), '2026-12-10 12:01:00-03');
  assert v_r.result = 'invalid', 'otra sesión no puede confirmar una verificación ajena';

  select count(*) into v_n from public.benefit_attempts where user_id in (v_user, v_user2);
  assert v_n = 7, format('los 7 rechazos con usuario quedan registrados con su motivo (%s)', v_n);

  ------------------------------------------------------------------------------------------------------
  -- 7. Login del barista: contraseña con hash y límite de intentos
  ------------------------------------------------------------------------------------------------------
  insert into public.venue_secrets (venue_id, password_hash)
  values (v_venue, extensions.crypt('clave-de-prueba-1', extensions.gen_salt('bf', 4)));
  assert (select password_hash from public.venue_secrets where venue_id = v_venue) <> 'clave-de-prueba-1', 'se guarda con hash';
  for i in 1..5 loop
    select * into v_r from public.venue_login('incorrecta', '203.0.113.9', 'hash-x' || i);
    assert v_r.result = 'wrong', format('intento %s: contraseña incorrecta', i);
  end loop;
  select * into v_r from public.venue_login('clave-de-prueba-1', '203.0.113.9', 'hash-bloqueado');
  assert v_r.result = 'locked', 'tras 5 fallos la IP queda bloqueada aunque la clave sea correcta';
  select * into v_r from public.venue_login('clave-de-prueba-1', '198.51.100.7', 'hash-ok');
  assert v_r.result = 'ok' and v_r.venue_id = v_venue, 'otra IP con la clave correcta entra';
  assert v_r.expires_at > now() + interval '29 days', 'la sesión dura 30 días';
  assert exists (select 1 from public.venue_session_get('hash-ok')), 'la sesión se encuentra por el hash del token';

  raise notice 'beneficio_cafe_test: todas las pruebas pasaron';
end;
$$;

rollback;

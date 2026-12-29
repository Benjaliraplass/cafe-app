-- Suscriptores de Orquesty al momento del pago (2026-12-29). Temporal, igual que 20261229170000.
--
-- Shopify avisa a n8n cada orden pagada y n8n manda ese correo a orquesty-sync con { add: [correo] }. La lista
-- completa sigue llegando cada hora desde Klaviyo y manda sobre lo demás, con una excepción: a quien entró por
-- aviso directo no se le quita el beneficio en las primeras 2 horas, porque Klaviyo puede no traerlo todavía.

alter table public.orquesty_subscribers add column if not exists direct_at timestamptz;
comment on column public.orquesty_subscribers.direct_at is
  'Último aviso directo de una orden pagada (Shopify -> n8n). Null si solo llegó en la lista completa.';

create or replace function public.orquesty_add(p_emails text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_emails text[] := array(select distinct lower(btrim(e)) from unnest(p_emails) e where btrim(coalesce(e, '')) <> '');
  v_allow int;
begin
  insert into public.orquesty_subscribers as t (email, direct_at)
  select unnest(v_emails), now()
  on conflict (email) do update set active = true, synced_at = now(), direct_at = now();

  insert into public.allowlist (email, source) select unnest(v_emails), 'orquesty' on conflict (email) do nothing;
  get diagnostics v_allow = row_count;

  return jsonb_build_object('added', cardinality(v_emails), 'allowlist_added', v_allow);
end;
$$;
revoke execute on function public.orquesty_add(text[]) from public, anon, authenticated;
grant execute on function public.orquesty_add(text[]) to service_role;

-- Igual que en 20261229170000, más la espera de 2 horas para los avisos directos.
create or replace function public.orquesty_apply(p_emails text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_emails text[] := array(select distinct lower(btrim(e)) from unnest(p_emails) e where btrim(coalesce(e, '')) <> '');
  v_prev int := (select count(*) from public.orquesty_subscribers where active);
  v_allow int;
  v_demoted int := 0;
begin
  insert into public.orquesty_subscribers as t (email)
  select unnest(v_emails)
  on conflict (email) do update set active = true, synced_at = now();

  if cardinality(v_emails) > 0 and cardinality(v_emails) * 2 >= v_prev then
    update public.orquesty_subscribers set active = false
    where active and email <> all (v_emails)
      and (direct_at is null or direct_at < now() - interval '2 hours');
    get diagnostics v_demoted = row_count;
  end if;

  insert into public.allowlist (email, source) select unnest(v_emails), 'orquesty' on conflict (email) do nothing;
  get diagnostics v_allow = row_count;

  return jsonb_build_object(
    'active', (select count(*) from public.orquesty_subscribers where active),
    'demoted', v_demoted, 'allowlist_added', v_allow
  );
end;
$$;
revoke execute on function public.orquesty_apply(text[]) from public, anon, authenticated;
grant execute on function public.orquesty_apply(text[]) to service_role;

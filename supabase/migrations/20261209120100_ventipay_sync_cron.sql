-- Sincronización de suscriptores de Ventipay cada 3 horas (pg_cron + pg_net -> Edge Function ventipay-sync).
-- La clave compartida se genera aquí dentro de Vault (`ventipay_sync_key`) y nunca sale de la base: el cron la
-- lee para firmar la llamada y la función la lee con service role (RPC ventipay_sync_key) para validarla.
-- Aplicar después de desplegar la función ventipay-sync.

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'ventipay_sync_key', 'Clave del cron -> ventipay-sync')
where not exists (select 1 from vault.secrets where name = 'ventipay_sync_key');

create or replace function public.ventipay_sync_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'ventipay_sync_key' limit 1;
$$;
revoke execute on function public.ventipay_sync_key() from public, anon, authenticated;

-- Cada 3 horas, al minuto 17 (UTC).
select cron.unschedule(jobid) from cron.job where jobname = 'ventipay-sync';
select cron.schedule(
  'ventipay-sync',
  '17 */3 * * *',
  $$
  select net.http_post(
    url := 'https://pfpqqwvnfusxrttajndu.supabase.co/functions/v1/ventipay-sync',
    headers := jsonb_build_object('content-type', 'application/json', 'x-sync-key', public.ventipay_sync_key()),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);

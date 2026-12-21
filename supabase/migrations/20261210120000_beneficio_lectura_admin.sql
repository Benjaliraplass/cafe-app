-- Beneficio café gratis: locales, beneficio y su relación pasan a ser legibles solo por admin (2026-12-10).
--
-- Antes cualquier usuario con sesión podía leer partner_venues (nombre y dirección), benefits y benefit_venues
-- directo desde la API. La app no lo necesita: Mi café recibe la regla y los locales desde la Edge Function
-- `benefit` (service role), y solo Admin lee estas tablas. Así los locales no quedan expuestos antes del
-- lanzamiento ni después. Las políticas *_admin_write (for all, is_admin()) siguen cubriendo la lectura del admin.

drop policy if exists benefits_select on public.benefits;
drop policy if exists partner_venues_select on public.partner_venues;
drop policy if exists benefit_venues_select on public.benefit_venues;

-- Bourbon Coffee Roasters, enero 2027. Segundo beneficio del mes, junto a Andariego: cupos independientes.
-- Queda programado: se muestra y se puede canjear desde el 2 de enero.
-- El local no puede canjear hasta que se le ponga contraseña en Admin -> Beneficios -> Locales.
-- Horario: lunes a sábado 9:00 a 20:30, domingo cerrado. El del viernes se asume igual al resto de la semana
-- (Maps solo mostraba el feriado del 1 de enero); se corrige en Admin si hace falta.
insert into public.partner_venues (name, address, instagram, maps_url, hours)
select 'Bourbon Coffee Roasters', 'Jaime Guzmán Errázuriz 3399, Ñuñoa', 'bourbon_coffee.cl', 'https://maps.app.goo.gl/GN3SnKEqArFGpSrB9',
  '{"1":["09:00","20:30"],"2":["09:00","20:30"],"3":["09:00","20:30"],"4":["09:00","20:30"],"5":["09:00","20:30"],"6":["09:00","20:30"]}'::jsonb
where not exists (select 1 from public.partner_venues where name = 'Bourbon Coffee Roasters');

insert into public.benefits (slug, name, description, items, active, starts_on, ends_on, visible_from)
values (
  'bourbon-enero-2027', 'Café gratis', '1 café a elección: espresso, americano, cappuccino o flat white',
  '{Espresso,Americano,Cappuccino,"Flat white"}', true, '2027-01-02', '2027-01-31', '2027-01-02'
)
on conflict (slug) do nothing;

insert into public.benefit_venues (benefit_id, venue_id)
select b.id, v.id from public.benefits b, public.partner_venues v
where b.slug = 'bourbon-enero-2027' and v.name = 'Bourbon Coffee Roasters'
on conflict do nothing;

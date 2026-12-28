-- Catálogo de molinos (SPEC §9): cómo se lee la escala de cada molino y sus rangos de partida por
-- método, con fuente. Lo usa suggest-recipe para que el ajuste de molienda salga de un dato verificado
-- y no del modelo, y Perfil para reconocer y sugerir el molino. Seed: supabase/seed/kb_grinders_2026_12.sql.
-- Lectura pública (anon y authenticated): contenido editorial con atribución. Escritura solo admin.

create table public.kb_grinders (
  id                text primary key,                 -- timemore-c5-esp
  brand             text not null,
  name              text not null,                    -- familia que comparte escala: "Timemore Chestnut C5 ESP"
  models            text[] not null default '{}',     -- modelos que se sugieren en Perfil
  aliases           text[] not null default '{}',     -- formas de escribirlo, minúsculas sin tildes; gana la más larga
  kind              text not null check (kind in ('manual', 'electrico', 'integrado')),
  scale_kind        text not null check (scale_kind in ('absoluta', 'relativa')),
                                                      -- absoluta: el número vale para cualquier unidad
                                                      -- relativa: depende de cada unidad; no se muestra número
  scale_note        text not null,                    -- frase para el usuario: cómo se lee (absoluta) o qué hacer (relativa)
  clicks_per_turn   int,
  microns_per_click numeric,
  ranges            jsonb not null default '{}'::jsonb check (jsonb_typeof(ranges) = 'object'),
                                                      -- { espresso, moka, aeropress, filtro, prensa, cold_brew }: texto en
                                                      -- las unidades del molino; solo los métodos que la fuente respalda
  espresso_ok       boolean,                          -- null = sin dato
  source_kind       text check (source_kind in ('fabricante', 'distribuidor', 'terceros')),
  source_name       text,
  source_url        text,
  notes             text,                             -- interno: discrepancias entre fuentes, pendientes
  verified_at       date,
  is_active         boolean not null default true,
  sort_order        int not null default 100,
  created_at        timestamptz not null default now()
);

alter table public.kb_grinders enable row level security;

create policy kb_grinders_select on public.kb_grinders for select to anon, authenticated using (true);
create policy kb_grinders_admin on public.kb_grinders for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.kb_grinders to anon, authenticated;

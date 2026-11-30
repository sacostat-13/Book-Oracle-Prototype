-- Series names with stray whitespace. 2026-11-30 (v0.75).
-- Spec: claude/seo-book-pages-v0.75-spec.md, section G1 (project docs)
-- Redirect: netlify/edge-functions/og-prerender.js, series branch
--
-- Search Console's "Crawled – currently not indexed" export listed
--   /series/Chronicles of the Imaginarium \nGeographica
--   /series/JoJo's Bizarre Adventure: Diamond is \nUnbreakable
-- The newline is in series.name, and every URL, canonical and sitemap entry is
-- built from series.name. normalized_name already strips whitespace (it keeps
-- only [a-z0-9]), so both spellings resolve to the same row — this only
-- changes the DISPLAY name, never which row a URL finds, and cannot collide
-- with another row's normalized_name.
--
-- Two parts:
--   1. Clean the rows that exist.
--   2. A trigger so no writer (upsert_series, the backfill scripts, a manual
--      edit) can store one again. A trigger rather than a change inside
--      upsert_series because there is more than one way into this table.
--
-- The old URLs keep working: og-prerender.js answers a series URL whose name
-- differs from the row's only in whitespace with a 301 to the clean one.
--
-- Idempotent.

create or replace function public.series_clean_name()
returns trigger
language plpgsql
as $$
begin
  if new.name is not null then
    new.name := regexp_replace(btrim(new.name), '\s+', ' ', 'g');
  end if;
  return new;
end;
$$;

drop trigger if exists series_clean_name on public.series;
create trigger series_clean_name
  before insert or update of name on public.series
  for each row execute function public.series_clean_name();

-- Fires the trigger above for every affected row.
update public.series
   set name = name
 where name ~ '(^\s|\s$|\s{2,}|[\n\r\t])';

-- -- Verification ------------------------------------------------------------
--   select count(*) from public.series where name ~ '(^\s|\s$|\s{2,}|[\n\r\t])';
--   -- expect 0
--   select name from public.series where normalized_name in
--     ('chroniclesoftheimaginariumgeographica', 'jojosbizarreadventurediamondisunbreakable');
--   -- expect single spaces

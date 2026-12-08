-- 20261208120000_reading_progress_updated_at.sql
--
-- v0.77: which open book is the one in hand?
--
-- The Dashboard puts one currently-reading book on the desk and lists the rest
-- under "Also reading". It chose by started_at, so the book in hand was the one
-- most recently begun, not the one the reader is actually moving through: start
-- a short book on the side and it takes the desk from the novel you log every
-- night. The rule is now "the book whose progress was logged most recently",
-- and nothing recorded when that was. This column does.
--
-- WHY A TRIGGER AND NOT A CLIENT WRITE
--
-- Progress is written from more than one place (pages from the progress modal,
-- minutes for audiobooks, and any future path), and an older bundle that is
-- still open in a tab knows nothing about this column. Stamping it in the
-- database means every write that changes progress counts, from any client.
-- It only stamps when pages_read or progress_minutes actually change, so
-- editing the page-count override alone does not make a book "active".
--
-- NULL IS A NORMAL STATE
--
-- Existing rows have no history to backfill from, and a book just started has
-- no progress yet. The app falls back to created_at (when the book was put on
-- the shelf) and then started_at, so ordering on an un-migrated row is exactly
-- the old ordering.

alter table public.currently_reading
  add column if not exists progress_updated_at timestamptz;

comment on column public.currently_reading.progress_updated_at is
  'When this reader last changed pages_read or progress_minutes on this book. Set by trigger currently_reading_stamp_progress; NULL until the first progress update. The Dashboard puts the most recently updated book on the desk (falling back to created_at).';

create or replace function public.currently_reading_stamp_progress()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.pages_read is distinct from old.pages_read
     or new.progress_minutes is distinct from old.progress_minutes then
    new.progress_updated_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists currently_reading_stamp_progress on public.currently_reading;
create trigger currently_reading_stamp_progress
  before update of pages_read, progress_minutes on public.currently_reading
  for each row execute function public.currently_reading_stamp_progress();

-- No index: the column is only read as part of the reader's own rows, which
-- are already fetched by user_id.

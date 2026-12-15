-- 20261215130000_account_deletion_fk.sql — v0.80
--
-- Account deletion (netlify/functions/delete-account.js) deletes the auth user
-- and lets foreign keys do the rest. Every reference to auth.users already says
-- ON DELETE CASCADE (the reader's own rows) or ON DELETE SET NULL (shared rows
-- they only touched) except one: club_join_requests.resolved_by, from the
-- original remote schema. With no action, deleting any club admin who ever
-- approved or rejected a request fails the whole delete.
--
-- The request belongs to the person who asked and to the club; who resolved it
-- is a detail that can go blank, like series.verified_by.
--
-- Known and intended: book_clubs.created_by is ON DELETE CASCADE, so a deleted
-- owner's clubs close for their members too. The delete confirmation says so.
--
-- Idempotent.

alter table public.club_join_requests
  drop constraint if exists club_join_requests_resolved_by_fkey;

alter table public.club_join_requests
  add constraint club_join_requests_resolved_by_fkey
  foreign key (resolved_by) references auth.users(id) on delete set null;

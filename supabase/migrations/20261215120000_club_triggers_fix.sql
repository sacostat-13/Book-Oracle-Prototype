-- 20261215120000_club_triggers_fix.sql — v0.79.1
--
-- Club membership, questions, replies and polls were all failing at the
-- database. Every one of these tables has a notification trigger, and each
-- trigger named columns its table does not have:
--
--   book_club_members  NEW.added_by       no such column
--   session_questions  NEW.question, s.*  the column is body; s was never joined
--   session_comments   sq.question        the column is body
--   club_polls         NEW.status         the column is closed
--
-- A trigger that raises rolls back the row it fired for. So creating a club
-- left a club with no members ("Club not found" for its own creator), nobody
-- could join one, and questions, replies and polls were refused. The client
-- ignored the membership error, which is why it looked like a display bug.
--
-- What this does:
--   1. adds book_club_members.added_by, which join_public_club(),
--      approve_join_request() and promote_from_waitlist() already write;
--   2. rewrites the four trigger functions against the real columns, and wraps
--      each so that a failed NOTIFICATION can never again undo the action it
--      was announcing (it logs a warning instead);
--   3. gives clubs created while this was broken their creator back as admin.
--
-- Idempotent.

-- 1 ── the missing column ────────────────────────────────────────────────────
alter table public.book_club_members
  add column if not exists added_by uuid references auth.users(id) on delete set null;

comment on column public.book_club_members.added_by is
  'Who added this member. Null or equal to user_id = joined by themselves, which sends no notification.';

-- 2 ── the triggers ──────────────────────────────────────────────────────────
create or replace function public.handle_club_member_notification()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.added_by is null or new.added_by = new.user_id then
    return new;
  end if;

  insert into public.notifications (user_id, type, actor_id, data)
  select new.user_id, 'club_invite', new.added_by,
         jsonb_build_object('club_id', c.id, 'club_name', c.name)
  from public.book_clubs c
  where c.id = new.club_id
    -- Approving a request adds the reader too, and sends its own join_approved.
    and not exists (
      select 1 from public.club_join_requests r
      where r.club_id = new.club_id
        and r.user_id = new.user_id
        and r.status in ('pending_approval', 'waitlisted')
    );

  return new;
exception when others then
  raise warning 'club_invite notification failed: %', sqlerrm;
  return new;
end;
$function$;

create or replace function public.handle_discussion_question_notification()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- Every member except the one who asked.
  insert into public.notifications (user_id, type, actor_id, data)
  select m.user_id, 'discussion_question', new.created_by,
         jsonb_build_object(
           'club_id',    c.id,
           'club_name',  c.name,
           'session_id', new.session_id,
           'question',   new.body
         )
  from public.book_clubs c
  join public.book_club_members m on m.club_id = c.id
  where c.id = new.club_id
    and m.user_id <> new.created_by;

  return new;
exception when others then
  raise warning 'discussion_question notification failed: %', sqlerrm;
  return new;
end;
$function$;

-- Security definer, unlike before: notifications' RLS only lets a reader write
-- their own rows, and this one is always for somebody else.
create or replace function public.handle_discussion_reply_notification()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_owner   uuid;
  v_subject text;
begin
  if new.parent_id is null then
    return new;
  end if;

  select created_by into v_owner
  from public.session_comments
  where id = new.parent_id;

  if v_owner is null or v_owner = new.created_by then
    return new;
  end if;

  -- What the thread is about: the question it answers, or, for a free comment,
  -- the session's title or its book.
  select coalesce(q.body, s.title, b.title) into v_subject
  from public.book_club_sessions s
  left join public.books b on b.id = s.book_id
  left join public.session_questions q on q.id = new.question_id
  where s.id = new.session_id;

  insert into public.notifications (user_id, type, actor_id, data)
  select v_owner, 'discussion_reply', new.created_by,
         jsonb_build_object(
           'club_id',    c.id,
           'club_name',  c.name,
           'session_id', new.session_id,
           'question',   v_subject,
           'preview',    left(new.body, 120)
         )
  from public.book_clubs c
  where c.id = new.club_id;

  return new;
exception when others then
  raise warning 'discussion_reply notification failed: %', sqlerrm;
  return new;
end;
$function$;

create or replace function public.handle_poll_notification()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_type   text;
  v_winner text;
begin
  -- Nested, not "tg_op = ... and old...": OLD does not exist on an insert.
  if tg_op = 'INSERT' then
    v_type := 'poll_started';
  elsif new.closed and not old.closed then
    v_type := 'poll_finalized';
    -- Most votes; a tie goes to the option listed first, as on the poll itself.
    select o.label into v_winner
    from public.poll_options o
    join public.poll_votes v on v.option_id = o.id
    where o.poll_id = new.id
    group by o.id, o.label, o."position"
    order by count(*) desc, o."position"
    limit 1;
    -- Closed without a vote: there is no choice to announce.
    if v_winner is null then
      return new;
    end if;
  else
    return new;
  end if;

  -- Every member except the poll's author, who was there.
  insert into public.notifications (user_id, type, actor_id, data)
  select m.user_id, v_type, new.created_by,
         jsonb_strip_nulls(jsonb_build_object(
           'club_id',   c.id,
           'club_name', c.name,
           'poll_id',   new.id,
           'question',  new.question,
           'winner',    v_winner
         ))
  from public.book_clubs c
  join public.book_club_members m on m.club_id = c.id
  where c.id = new.club_id
    and m.user_id <> new.created_by;

  return new;
exception when others then
  raise warning 'poll notification failed: %', sqlerrm;
  return new;
end;
$function$;

-- 3 ── repair ────────────────────────────────────────────────────────────────
-- A creator cannot leave their own club in the app, so a club whose creator is
-- not a member is always one of the broken ones.
insert into public.book_club_members (club_id, user_id, role)
select c.id, c.created_by, 'admin'
from public.book_clubs c
where not exists (
  select 1 from public.book_club_members m
  where m.club_id = c.id and m.user_id = c.created_by
)
on conflict (club_id, user_id) do nothing;

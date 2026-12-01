-- v0.76 — Lemon Squeezy → Paddle.
--
-- profile_billing held ls_customer_id / ls_subscription_id. Lemon Squeezy stops
-- processing on 2027-03-31; billing moves to Paddle. The columns become
-- provider-neutral so the next switch, if there is one, is a code change only.
--
-- Existing LS rows are kept and tagged 'lemonsqueezy'. manage-subscription
-- treats a non-Paddle subscription id as `subscription_missing`, and
-- create-checkout-session clears it when the reader starts a Paddle checkout.
--
-- billing_last_event_at: occurred_at of the last webhook applied for this
-- reader. paddle-webhook skips anything older (Paddle doesn't guarantee order).
--
-- RLS is unchanged: the table stays service-role only (no client policies).

alter table public.profile_billing
  add column if not exists billing_provider        text,
  add column if not exists billing_customer_id     text,
  add column if not exists billing_subscription_id text,
  add column if not exists billing_last_event_at   timestamptz;

update public.profile_billing
   set billing_provider        = 'lemonsqueezy',
       billing_customer_id     = ls_customer_id,
       billing_subscription_id = ls_subscription_id
 where billing_provider is null
   and (ls_customer_id is not null or ls_subscription_id is not null);

alter table public.profile_billing
  drop column if exists ls_customer_id,
  drop column if exists ls_subscription_id;

alter table public.profile_billing
  drop constraint if exists profile_billing_provider_check;
alter table public.profile_billing
  add constraint profile_billing_provider_check
  check (billing_provider is null or billing_provider in ('paddle', 'lemonsqueezy'));

-- The webhook falls back to these lookups when an event carries no user_id.
create index if not exists profile_billing_subscription_idx
  on public.profile_billing (billing_subscription_id)
  where billing_subscription_id is not null;
create index if not exists profile_billing_customer_idx
  on public.profile_billing (billing_customer_id)
  where billing_customer_id is not null;

comment on column public.profile_billing.billing_provider is
  'paddle | lemonsqueezy. Which provider the ids below belong to.';
comment on column public.profile_billing.billing_last_event_at is
  'occurred_at of the last billing webhook applied; older events are skipped.';

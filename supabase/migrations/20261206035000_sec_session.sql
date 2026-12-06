begin;

create schema sec;
revoke all on schema sec from public;

create table sec.app_user (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  auth_subject uuid not null unique,
  display_name text not null,
  email_normalized text not null unique,
  is_owner boolean not null default false,
  status text not null check (status in ('active', 'inactive')),
  permission_version bigint not null default 1 check (permission_version > 0)
);

create unique index app_user_single_owner on sec.app_user (is_owner) where is_owner;

create table sec.session (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  user_id uuid not null references sec.app_user(id),
  provider_session uuid not null unique,
  started_at timestamptz not null,
  last_activity_at timestamptz not null,
  absolute_expires_at timestamptz not null,
  revoked_at timestamptz,
  permission_version bigint not null check (permission_version > 0),
  aal text not null check (aal in ('aal1', 'aal2')),
  device_label text,
  constraint session_activity_window check (
    last_activity_at >= started_at and last_activity_at < absolute_expires_at
  ),
  constraint session_absolute_window check (
    absolute_expires_at = started_at + interval '12 hours'
  )
);

create index session_user_revoked on sec.session (user_id, revoked_at);

-- Private contract. The caller supplies claims from a verified provider session.
-- The database clock and stored session state are authoritative.
create function sec.active_session(
  subject uuid, provider_session_id uuid, provider_aal text
) returns table (user_id uuid, expires_at timestamptz, warn_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select account.id, deadline.expires_at, deadline.expires_at - interval '2 minutes'
  from sec.session as session
  join sec.app_user as account on account.id = session.user_id
  cross join lateral (
    select least(session.absolute_expires_at, session.last_activity_at + interval '60 minutes') as expires_at
  ) as deadline
  where session.provider_session = provider_session_id
    and account.auth_subject = subject
    and provider_aal = 'aal2'
    and session.aal = 'aal2'
    and account.status = 'active'
    and account.permission_version = session.permission_version
    and session.revoked_at is null
    and statement_timestamp() >= session.last_activity_at
    and statement_timestamp() < deadline.expires_at;
$$;

revoke all on all tables in schema sec from public;
revoke all on function sec.active_session(uuid, uuid, text) from public;
alter table sec.app_user enable row level security;
alter table sec.session enable row level security;

commit;

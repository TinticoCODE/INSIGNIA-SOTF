begin;

-- This allowlist is empty on installation. Only the guarded local preflight script provisions it.
create table sec.local_password_account (
  user_id uuid primary key references sec.app_user(id) on delete cascade
);
alter table sec.local_password_account enable row level security;
revoke all on sec.local_password_account from public, anon, authenticated, service_role;

create function sec.local_password_permitted(account_id uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists (
    select 1 from sec.local_password_account as opted_in
    join sec.app_user as account on account.id = opted_in.user_id
    where account.id = account_id and account.status = 'active' and not account.is_owner
      and account.email_normalized ~ '^insignia-prueba-[a-z0-9-]+@example[.]com$'
      and exists (select 1 from sec.user_role as membership
        join sec.role as role on membership.role_id = role.id
        where membership.user_id = account.id and role.active)
      and not exists (select 1 from sec.user_role as membership
        join sec.role as role on membership.role_id = role.id
        where membership.user_id = account.id
          and (not role.is_builtin or role.code not in ('sales', 'inventory', 'accounting')))
      and not exists (select 1 from sec.user_permission as exception where exception.user_id = account.id)
  );
$$;

revoke all on function sec.local_password_permitted(uuid) from public, anon, authenticated, service_role;


create or replace function sec.active_session(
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
    and session.aal = provider_aal
    and (provider_aal = 'aal2' or (provider_aal = 'aal1' and sec.local_password_permitted(account.id)))
    and account.status = 'active'
    and account.permission_version = session.permission_version
    and session.revoked_at is null
    and statement_timestamp() >= session.last_activity_at
    and statement_timestamp() < deadline.expires_at;
$$;

create or replace function sec.register_session(
  subject uuid, provider_session_id uuid, provider_aal text, authenticated_at timestamptz
) returns table (user_id uuid, expires_at timestamptz, warn_at timestamptz)
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  account sec.app_user%rowtype;
  checked_at timestamptz;
begin
  if (provider_aal is null or provider_aal not in ('aal1', 'aal2')) or provider_session_id is null or authenticated_at is null then
    return;
  end if;

  select candidate.* into account
  from sec.app_user as candidate
  where candidate.auth_subject = subject and candidate.status = 'active'
  for update;

  if not found then return; end if;
  checked_at := statement_timestamp();
  if (provider_aal = 'aal1' and not sec.local_password_permitted(account.id)) or authenticated_at < account.security_changed_at
     or authenticated_at > checked_at
     or authenticated_at + interval '12 hours' <= checked_at then
    return;
  end if;

  insert into sec.session (
    user_id, provider_session, started_at, last_activity_at, absolute_expires_at, permission_version, aal
  )
  values (
    account.id, provider_session_id, authenticated_at, checked_at,
    authenticated_at + interval '12 hours', account.permission_version, provider_aal
  )
  on conflict (provider_session) do nothing;

  return query select active.user_id, active.expires_at, active.warn_at
  from sec.active_session(subject, provider_session_id, provider_aal) as active;
end;
$$;

create or replace function sec.current_provider_session()
returns table (subject uuid, session_id uuid, started_at timestamptz)
language plpgsql stable security invoker set search_path = ''
as $$
declare
  claims jsonb := auth.jwt();
  caller uuid := auth.uid();
  requested_session uuid;
begin
  if caller is null
     or claims ->> 'role' is distinct from 'authenticated'
     or claims -> 'is_anonymous' is distinct from 'false'::jsonb then
    return;
  end if;

  if coalesce(claims ->> 'session_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return;
  end if;
  requested_session := (claims ->> 'session_id')::uuid;

  return query
    select caller, provider.id, provider.created_at
    from auth.sessions as provider
    where provider.id = requested_session and provider.user_id = caller
      and (
      claims ->> 'aal' = 'aal2'
      or (claims ->> 'aal' = 'aal1' and exists (
        select 1 from sec.app_user as account
        where account.auth_subject = caller and sec.local_password_permitted(account.id)
      ))
    )
    and (provider.not_after is null or provider.not_after > statement_timestamp());
end;
$$;

create or replace function public.start_erp_session()
returns table (expires_at timestamptz, warn_at timestamptz)
language sql volatile security definer set search_path = ''
as $$
  select registered.expires_at, registered.warn_at
  from sec.current_provider_session() as provider
  cross join lateral sec.register_session(provider.subject, provider.session_id, auth.jwt()->>'aal', provider.started_at) as registered;
$$;

create or replace function sec.current_erp_session()
returns table (user_id uuid, expires_at timestamptz, warn_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select app_session.user_id, app_session.expires_at, app_session.warn_at
  from sec.current_provider_session() as provider
  cross join lateral sec.active_session(provider.subject, provider.session_id, auth.jwt()->>'aal') as app_session;
$$;

create or replace function inv.catalog_actor(requested_action text)
returns uuid language sql stable security invoker set search_path = ''
as $$
  select session.user_id
  from sec.current_provider_session() as provider
  cross join lateral sec.active_session(provider.subject, provider.session_id, auth.jwt()->>'aal') as session
  where sec.allows_permission(provider.subject, provider.session_id, auth.jwt()->>'aal',
    'inventory', requested_action, 'public_catalog', null);
$$;

create or replace function crm.directory_actor(requested_module text, requested_action text, requested_field text)
returns uuid language sql stable security invoker set search_path = ''
as $$
  select session.user_id
  from sec.current_provider_session() as provider
  cross join lateral sec.active_session(provider.subject, provider.session_id, auth.jwt()->>'aal') as session
  where sec.allows_permission(provider.subject, provider.session_id, auth.jwt()->>'aal',
    requested_module, requested_action, requested_field, null);
$$;

commit;

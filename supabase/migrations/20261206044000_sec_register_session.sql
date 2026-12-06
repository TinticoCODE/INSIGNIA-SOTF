begin;

alter table sec.app_user add column security_changed_at timestamptz not null default clock_timestamp();

create function sec.set_account_security_epoch()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.permission_version > old.permission_version then
    new.security_changed_at := greatest(old.security_changed_at, clock_timestamp());
  else
    new.security_changed_at := old.security_changed_at;
  end if;
  return new;
end;
$$;

-- PostgreSQL runs triggers of the same kind alphabetically, after account_security_version.
create trigger account_session_epoch before update on sec.app_user
for each row execute function sec.set_account_security_epoch();

-- Called only after verifying the provider's interactive authentication event.
-- authenticated_at is the initial authentication instant, not the token refresh time.
create function sec.register_session(
  subject uuid, provider_session_id uuid, provider_aal text, authenticated_at timestamptz
) returns table (user_id uuid, expires_at timestamptz, warn_at timestamptz)
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  account sec.app_user%rowtype;
  checked_at timestamptz;
begin
  if provider_aal is distinct from 'aal2' or provider_session_id is null or authenticated_at is null then
    return;
  end if;

  select candidate.* into account
  from sec.app_user as candidate
  where candidate.auth_subject = subject and candidate.status = 'active'
  for update;

  checked_at := statement_timestamp();
  if not found or authenticated_at < account.security_changed_at
     or authenticated_at > checked_at
     or authenticated_at + interval '12 hours' <= checked_at then
    return;
  end if;

  insert into sec.session (
    user_id, provider_session, started_at, last_activity_at, absolute_expires_at, permission_version, aal
  )
  values (
    account.id, provider_session_id, authenticated_at, checked_at,
    authenticated_at + interval '12 hours', account.permission_version, 'aal2'
  )
  on conflict (provider_session) do nothing;

  return query select active.user_id, active.expires_at, active.warn_at
  from sec.active_session(subject, provider_session_id, provider_aal) as active;
end;
$$;

revoke execute on function sec.set_account_security_epoch(),
  sec.register_session(uuid, uuid, text, timestamptz) from public;

commit;

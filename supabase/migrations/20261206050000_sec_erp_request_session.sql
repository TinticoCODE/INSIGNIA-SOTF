begin;

-- Internal request context. Auth owns the provider record and PostgREST verifies the JWT.
create function sec.current_provider_session()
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
     or claims ->> 'aal' is distinct from 'aal2'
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
      and (provider.not_after is null or provider.not_after > statement_timestamp());
end;
$$;

create or replace function public.start_erp_session()
returns table (expires_at timestamptz, warn_at timestamptz)
language sql volatile security definer set search_path = ''
as $$
  select registered.expires_at, registered.warn_at
  from sec.current_provider_session() as provider
  cross join lateral sec.register_session(provider.subject, provider.session_id, 'aal2', provider.started_at) as registered;
$$;

create function sec.current_erp_session()
returns table (user_id uuid, expires_at timestamptz, warn_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select app_session.user_id, app_session.expires_at, app_session.warn_at
  from sec.current_provider_session() as provider
  cross join lateral sec.active_session(provider.subject, provider.session_id, 'aal2') as app_session;
$$;

-- Read-only endpoint. Evaluating session status does not register or renew activity.
create function public.erp_session_status()
returns table (expires_at timestamptz, warn_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select session.expires_at, session.warn_at
  from sec.current_erp_session() as session;
$$;

revoke all on function sec.current_provider_session(), sec.current_erp_session()
  from public, anon, authenticated, service_role;
revoke all on function public.erp_session_status() from public, anon, authenticated, service_role;
grant execute on function public.erp_session_status() to authenticated;

commit;

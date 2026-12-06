begin;

-- PostgREST supplies verified JWT claims. This RPC takes no identity or clock parameters.
create function public.start_erp_session()
returns table (expires_at timestamptz, warn_at timestamptz)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  claims jsonb := auth.jwt();
  subject uuid := auth.uid();
  provider_session_id uuid;
  authenticated_at timestamptz;
begin
  if subject is null
     or claims ->> 'role' is distinct from 'authenticated'
     or claims ->> 'aal' is distinct from 'aal2'
     or claims -> 'is_anonymous' is distinct from 'false'::jsonb then
    return;
  end if;

  if coalesce(claims ->> 'session_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return;
  end if;
  provider_session_id := (claims ->> 'session_id')::uuid;

  select provider.created_at into authenticated_at
  from auth.sessions as provider
  where provider.id = provider_session_id and provider.user_id = subject
    and (provider.not_after is null or provider.not_after > statement_timestamp());

  if not found then
    return;
  end if;

  return query
    select registered.expires_at, registered.warn_at
    from sec.register_session(subject, provider_session_id, 'aal2', authenticated_at) as registered;
end;
$$;

revoke all on function public.start_erp_session() from public, anon, authenticated, service_role;
grant execute on function public.start_erp_session() to authenticated;

commit;

begin;

-- Only call from a verified server action representing a real user interaction.
create function sec.record_session_activity(subject uuid, provider_session_id uuid, provider_aal text)
returns boolean language sql volatile security invoker set search_path = ''
as $$
  with renewed as (
    update sec.session as target
    set last_activity_at = greatest(target.last_activity_at, statement_timestamp())
    from sec.active_session(subject, provider_session_id, provider_aal) as caller
    where target.user_id = caller.user_id
      and target.provider_session = provider_session_id
      and target.revoked_at is null
      and statement_timestamp() < target.absolute_expires_at
    returning target.id
  )
  select exists (select 1 from renewed);
$$;

create function sec.own_active_sessions(subject uuid, provider_session_id uuid, provider_aal text)
returns table (id uuid, started_at timestamptz, last_activity_at timestamptz, is_current boolean)
language sql stable security invoker set search_path = ''
as $$
  select target.id, target.started_at, target.last_activity_at,
         target.provider_session = provider_session_id
  from sec.active_session(subject, provider_session_id, provider_aal) as caller
  join sec.session as target on target.user_id = caller.user_id
  join sec.app_user as account on account.id = caller.user_id
  where target.revoked_at is null
    and target.permission_version = account.permission_version
    and statement_timestamp() >= target.last_activity_at
    and statement_timestamp() < least(target.absolute_expires_at, target.last_activity_at + interval '60 minutes')
  order by target.last_activity_at desc, target.id;
$$;

-- Uses ERP session IDs, which cannot be reused as provider credentials.
create function sec.revoke_own_sessions(
  subject uuid, provider_session_id uuid, provider_aal text,
  target_session_ids uuid[], command_correlation uuid
) returns bigint language sql volatile security invoker set search_path = ''
as $$
  with caller as (
    select user_id from sec.active_session(subject, provider_session_id, provider_aal)
  ), revoked as (
    update sec.session as target
    set revoked_at = statement_timestamp()
    from caller
    where target.user_id = caller.user_id
      and target.id = any(target_session_ids)
      and target.revoked_at is null
    returning target.id, target.user_id
  ), audited as (
    insert into sec.audit_event (actor_id, action, entity_kind, entity_id, outcome, correlation_id)
    select user_id, 'revoke_own_session', 'session', id, 'confirmed', command_correlation
    from revoked
    returning id
  )
  select count(*) from audited;
$$;

revoke execute on function sec.record_session_activity(uuid, uuid, text),
  sec.own_active_sessions(uuid, uuid, text),
  sec.revoke_own_sessions(uuid, uuid, text, uuid[], uuid) from public;

commit;

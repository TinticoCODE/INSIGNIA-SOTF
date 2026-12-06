begin;

create schema core;
revoke all on schema core from public;

create table core.operation (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  actor_id uuid references sec.app_user(id),
  kind text not null check (btrim(kind) <> ''),
  idempotency_key text not null check (btrim(idempotency_key) <> ''),
  payload_hash bytea not null check (octet_length(payload_hash) = 32),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'denied', 'conflict')),
  result jsonb,
  correlation_id uuid not null,
  constraint operation_idempotency unique nulls not distinct (actor_id, kind, idempotency_key),
  constraint operation_confirmed_result check (status <> 'confirmed' or jsonb_typeof(result) is not distinct from 'object')
);

create table sec.audit_event (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  operation_id uuid references core.operation(id),
  actor_id uuid references sec.app_user(id),
  action text not null check (btrim(action) <> ''),
  entity_kind text not null check (btrim(entity_kind) <> ''),
  entity_id uuid,
  occurred_at timestamptz not null default statement_timestamp(),
  before_redacted jsonb,
  after_redacted jsonb,
  reason text,
  outcome text not null check (outcome in ('confirmed', 'denied', 'conflict', 'failed')),
  correlation_id uuid not null,
  corrects uuid references sec.audit_event(id),
  constraint audit_correction_reason check (corrects is null or nullif(btrim(reason), '') is not null),
  constraint audit_correction_not_self check (corrects is distinct from id)
);

create index audit_event_timeline on sec.audit_event (occurred_at, id);
create index audit_event_entity on sec.audit_event (entity_kind, entity_id, occurred_at);

create function sec.reject_audit_change()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'audit history is append-only' using errcode = '55000';
end;
$$;

create trigger audit_append_only before update or delete or truncate on sec.audit_event
for each statement execute function sec.reject_audit_change();

create function core.guard_operation()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'operation history cannot be deleted' using errcode = '55000';
  end if;
  if old.status <> 'pending'
     or row(new.id, new.created_at, new.actor_id, new.kind, new.idempotency_key, new.payload_hash, new.correlation_id)
        is distinct from row(old.id, old.created_at, old.actor_id, old.kind, old.idempotency_key, old.payload_hash, old.correlation_id) then
    raise exception 'operation identity and final results are immutable' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger operation_history before update or delete on core.operation
for each row execute function core.guard_operation();

create trigger operation_no_truncate before truncate on core.operation
for each statement execute function core.guard_operation();

-- Private entry point for a command after session, permission and domain validation.
-- New claims and all effects belong to the same caller transaction.
create function core.claim_operation(
  command_actor uuid, command_kind text, command_key text,
  command_hash bytea, command_correlation uuid
) returns table (operation_id uuid, disposition text, operation_result jsonb)
language plpgsql security invoker set search_path = ''
as $$
declare
  stored core.operation%rowtype;
begin
  insert into core.operation (actor_id, kind, idempotency_key, payload_hash, correlation_id)
  values (command_actor, command_kind, command_key, command_hash, command_correlation)
  on conflict on constraint operation_idempotency do nothing
  returning * into stored;

  if found then
    return query select stored.id, 'new'::text, null::jsonb;
    return;
  end if;

  select op.* into strict stored
  from core.operation as op
  where op.actor_id is not distinct from command_actor
    and op.kind = command_kind and op.idempotency_key = command_key;

  if stored.payload_hash is distinct from command_hash then
    return query select null::uuid, 'conflict'::text, null::jsonb;
    return;
  end if;

  return query select stored.id, stored.status, stored.result;
end;
$$;

-- Command results and audit inserts either both succeed or both revert.
create function core.confirm_operation(
  operation_id uuid, command_result jsonb, target_kind text, target_id uuid
) returns void language plpgsql security invoker set search_path = ''
as $$
declare
  completed core.operation%rowtype;
begin
  update core.operation as op set status = 'confirmed', result = command_result
  where op.id = operation_id and op.status = 'pending'
  returning * into strict completed;

  insert into sec.audit_event (operation_id, actor_id, action, entity_kind, entity_id, outcome, correlation_id)
  values (completed.id, completed.actor_id, completed.kind, target_kind, target_id, 'confirmed', completed.correlation_id);
end;
$$;

alter table core.operation enable row level security;
alter table sec.audit_event enable row level security;
revoke all on core.operation, sec.audit_event from public;
revoke execute on function core.guard_operation(), sec.reject_audit_change(),
  core.claim_operation(uuid, text, text, bytea, uuid),
  core.confirm_operation(uuid, jsonb, text, uuid) from public;

commit;

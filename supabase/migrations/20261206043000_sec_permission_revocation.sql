begin;

alter table sec.app_user add constraint owner_must_be_active check (not is_owner or status = 'active');

create function sec.guard_account_security()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.is_owner then
      raise exception 'protected owner identity' using errcode = '55000';
    end if;
    return old;
  end if;
  if new.is_owner is distinct from old.is_owner
     or (old.is_owner and (new.status, new.auth_subject, new.email_normalized)
         is distinct from (old.status, old.auth_subject, old.email_normalized)) then
    raise exception 'protected owner identity' using errcode = '55000';
  end if;
  if new.auth_subject is distinct from old.auth_subject
     or new.email_normalized is distinct from old.email_normalized
     or new.status is distinct from old.status then
    new.permission_version := greatest(new.permission_version, old.permission_version + 1);
  end if;
  if new.permission_version < old.permission_version then
    raise exception 'permission version cannot decrease' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger account_security_version before update or delete on sec.app_user
for each row execute function sec.guard_account_security();

create function sec.revoke_superseded_sessions()
returns trigger language plpgsql set search_path = ''
as $$
begin
  update sec.session set revoked_at = clock_timestamp()
  where user_id = new.id and revoked_at is null and permission_version < new.permission_version;
  return null;
end;
$$;

create trigger account_security_revoke after update on sec.app_user
for each row when (new.permission_version > old.permission_version)
execute function sec.revoke_superseded_sessions();

create function sec.invalidate_user_permissions()
returns trigger language plpgsql set search_path = ''
as $$
declare
  affected_users uuid[];
begin
  if tg_op = 'UPDATE' and new is not distinct from old then return null; end if;
  if tg_op = 'INSERT' then
    affected_users := array[new.user_id];
  elsif tg_op = 'DELETE' then
    affected_users := array[old.user_id];
  else
    affected_users := array[old.user_id, new.user_id];
  end if;
  update sec.app_user set permission_version = permission_version + 1 where id = any(affected_users);
  return null;
end;
$$;

create trigger membership_invalidate after insert or update or delete on sec.user_role
for each row execute function sec.invalidate_user_permissions();
create trigger exception_invalidate after insert or update or delete on sec.user_permission
for each row execute function sec.invalidate_user_permissions();

create function sec.invalidate_role_members()
returns trigger language plpgsql set search_path = ''
as $$
declare
  affected_roles uuid[];
begin
  if tg_op = 'UPDATE' and new is not distinct from old then return null; end if;
  if tg_table_name = 'role' then
    affected_roles := array[new.id];
  elsif tg_op = 'INSERT' then
    affected_roles := array[new.role_id];
  elsif tg_op = 'DELETE' then
    affected_roles := array[old.role_id];
  else
    affected_roles := array[old.role_id, new.role_id];
  end if;
  update sec.app_user as account set permission_version = account.permission_version + 1
  where exists (
    select 1 from sec.user_role as membership
    where membership.user_id = account.id and membership.role_id = any(affected_roles)
  );
  return null;
end;
$$;

create trigger role_grant_invalidate after insert or update or delete on sec.role_permission
for each row execute function sec.invalidate_role_members();
create trigger role_status_invalidate after update on sec.role
for each row when (old.active is distinct from new.active or old.code is distinct from new.code)
execute function sec.invalidate_role_members();

create function sec.guard_owner_assignment()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from sec.role where id = new.role_id and code = 'owner')
     and not exists (select 1 from sec.app_user where id = new.user_id and is_owner) then
    raise exception 'protected owner role' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger membership_guard_owner before insert or update on sec.user_role
for each row execute function sec.guard_owner_assignment();

create function sec.guard_owner_role()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'protected owner role' using errcode = '55000';
  end if;
  if new.code <> 'owner' or not new.active or not new.is_builtin then
    raise exception 'protected owner role' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger role_guard_owner before update or delete on sec.role
for each row when (old.code = 'owner') execute function sec.guard_owner_role();

create function sec.guard_permission_identity()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if (new.module, new.action, new.field_scope) is distinct from (old.module, old.action, old.field_scope) then
    raise exception 'permission identity is immutable' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger permission_identity before update on sec.permission
for each row execute function sec.guard_permission_identity();

revoke execute on function sec.guard_account_security(), sec.revoke_superseded_sessions(),
  sec.invalidate_user_permissions(), sec.invalidate_role_members(), sec.guard_owner_assignment(),
  sec.guard_owner_role(), sec.guard_permission_identity() from public;

commit;

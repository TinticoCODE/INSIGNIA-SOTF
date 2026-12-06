begin;

create table sec.role (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  code text not null unique check (btrim(code) <> ''),
  name text not null check (btrim(name) <> ''),
  is_builtin boolean not null default false,
  active boolean not null default true
);

create table sec.permission (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  module text not null check (btrim(module) <> ''),
  action text not null check (btrim(action) <> ''),
  field_scope text not null check (btrim(field_scope) <> ''),
  unique (module, action, field_scope)
);

create table sec.role_permission (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  role_id uuid not null references sec.role(id),
  permission_id uuid not null references sec.permission(id),
  effect text not null check (effect in ('allow', 'deny')),
  unique (role_id, permission_id)
);

create table sec.user_role (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  user_id uuid not null references sec.app_user(id),
  role_id uuid not null references sec.role(id),
  assigned_by uuid not null references sec.app_user(id),
  unique (user_id, role_id)
);

create table sec.user_permission (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  user_id uuid not null references sec.app_user(id),
  permission_id uuid not null references sec.permission(id),
  effect text not null check (effect in ('allow', 'deny')),
  scope jsonb not null,
  constraint user_permission_scope check (
    case when scope = '{}'::jsonb then true
         when jsonb_typeof(scope) = 'object' then
           (scope - 'object_id' = '{}'::jsonb
             and jsonb_typeof(scope -> 'object_id') = 'string'
             and (scope ->> 'object_id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') is true
         else false
    end
  ),
  unique (user_id, permission_id)
);

insert into sec.role (code, name, is_builtin) values
  ('owner', 'Propietario', true),
  ('administrator', 'Administrador', true),
  ('sales', 'Ventas', true),
  ('production', 'Producción', true),
  ('inventory', 'Inventario', true),
  ('accounting', 'Contabilidad', true);

-- Private evaluation for an already verified provider identity.
-- Scoped exceptions apply only to the exact object supplied by the command.
create function sec.allows_permission(
  subject uuid, provider_session_id uuid, provider_aal text,
  requested_module text, requested_action text, requested_field text, requested_object uuid
) returns boolean language sql stable security invoker set search_path = ''
as $$
  with active_user as (
    select session.user_id
    from sec.active_session(subject, provider_session_id, provider_aal) as session
  ), requested_permission as (
    select id from sec.permission
    where module = requested_module and action = requested_action and field_scope = requested_field
  ), effects as (
    select grant_for_role.effect
    from active_user
    join sec.user_role as membership on membership.user_id = active_user.user_id
    join sec.role as role on role.id = membership.role_id and role.active
    join sec.app_user as account on account.id = active_user.user_id
      and (role.code <> 'owner' or account.is_owner)
    join sec.role_permission as grant_for_role on grant_for_role.role_id = role.id
    join requested_permission on requested_permission.id = grant_for_role.permission_id
    union all
    select exception.effect
    from active_user
    join sec.user_permission as exception on exception.user_id = active_user.user_id
    join requested_permission on requested_permission.id = exception.permission_id
    where exception.scope = '{}'::jsonb
       or (requested_object is not null and exception.scope = jsonb_build_object('object_id', requested_object))
  )
  select exists(select 1 from effects where effect = 'allow')
     and not exists(select 1 from effects where effect = 'deny');
$$;

alter table sec.role enable row level security;
alter table sec.permission enable row level security;
alter table sec.role_permission enable row level security;
alter table sec.user_role enable row level security;
alter table sec.user_permission enable row level security;
revoke all on sec.role, sec.permission, sec.role_permission, sec.user_role, sec.user_permission from public;
revoke execute on function sec.allows_permission(uuid, uuid, text, text, text, text, uuid) from public;

commit;

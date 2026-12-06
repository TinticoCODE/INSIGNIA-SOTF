begin;

create table buy.supplier_category (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  name text not null check (length(btrim(name)) between 1 and 80),
  active boolean not null default true
);
create unique index supplier_category_unique_name on buy.supplier_category (lower(name));

create table buy.supplier_category_link (
  created_at timestamptz not null default statement_timestamp(),
  supplier_id uuid not null references buy.supplier(id),
  category_id uuid not null references buy.supplier_category(id),
  primary key (supplier_id, category_id)
);
alter table buy.supplier add column category_version integer not null default 0 check (category_version >= 0);
alter table buy.supplier_category enable row level security;
alter table buy.supplier_category_link enable row level security;
revoke all on buy.supplier_category, buy.supplier_category_link from public, anon, authenticated, service_role;

insert into sec.permission (module, action, field_scope)
values ('purchasing', 'manage_supplier_category', 'directory'),
       ('purchasing', 'assign_supplier_category', 'directory');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and role.code in ('owner', 'administrator')
  and permission.module = 'purchasing'
  and permission.action in ('manage_supplier_category', 'assign_supplier_category')
  and permission.field_scope = 'directory';

create or replace function public.party_directory(directory_kind text, search_text text default '', page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  area text;
  contact_allowed boolean;
  people jsonb;
begin
  area := case directory_kind when 'customer' then 'crm' when 'supplier' then 'purchasing' end;
  if area is null or search_text is null or length(search_text) > 160 or page_offset is null or page_offset < 0 then
    raise invalid_parameter_value using message = 'Filtros inválidos.';
  end if;
  if crm.directory_actor(area, 'read_directory', 'directory') is null then raise insufficient_privilege; end if;
  contact_allowed := crm.directory_actor(area, 'read_directory', 'contact') is not null;

  select coalesce(jsonb_agg(to_jsonb(entry) order by entry.name, entry.id), '[]'::jsonb) into people
  from (
    select coalesce(customer.id, supplier.id) as id, party.display_name as name, party.party_type, party.country_code,
      currency.code as currency, coalesce(supplier.category_version, 0) as category_version,
      case when directory_kind = 'supplier' then coalesce((
        select jsonb_agg(jsonb_build_object('id', category.id, 'name', category.name) order by category.name, category.id)
        from buy.supplier_category_link as link join buy.supplier_category as category on category.id = link.category_id
        where link.supplier_id = supplier.id and category.active
      ), '[]'::jsonb) else '[]'::jsonb end as categories,
      case when contact_allowed then (
        select jsonb_object_agg(contact.kind, contact.value)
        from crm.contact as contact where contact.party_id = party.id and contact.is_primary
      ) end as contact
    from crm.party as party
    left join crm.customer as customer on directory_kind = 'customer' and customer.party_id = party.id and customer.status = 'active'
    left join buy.supplier as supplier on directory_kind = 'supplier' and supplier.party_id = party.id and supplier.active
    left join core.currency as currency on currency.id = supplier.currency_id
    where party.status = 'active' and coalesce(customer.id, supplier.id) is not null
      and position(lower(btrim(search_text)) in lower(party.display_name)) > 0
    order by party.display_name, coalesce(customer.id, supplier.id)
    limit 26 offset page_offset
  ) as entry;

  return jsonb_build_object('entries', case when jsonb_array_length(people) > 25 then people - 25 else people end,
    'has_more', jsonb_array_length(people) > 25,
    'can_create', crm.directory_actor(area, 'create_party', 'directory') is not null,
    'can_manage_categories', case when directory_kind = 'supplier' then
      crm.directory_actor('purchasing', 'manage_supplier_category', 'directory') is not null else false end,
    'can_assign_categories', case when directory_kind = 'supplier' then
      crm.directory_actor('purchasing', 'assign_supplier_category', 'directory') is not null else false end);
end;
$$;

create function public.supplier_category_list()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  categories jsonb;
begin
  if crm.directory_actor('purchasing', 'read_directory', 'directory') is null then raise insufficient_privilege; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', category.id, 'name', category.name)
    order by category.name, category.id), '[]'::jsonb) into categories
  from buy.supplier_category as category where category.active;
  return jsonb_build_object('categories', categories,
    'can_manage', crm.directory_actor('purchasing', 'manage_supplier_category', 'directory') is not null);
end;
$$;

create function public.create_supplier_category(operation_key uuid, category_name text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'manage_supplier_category', 'directory');
  operation record;
  created buy.supplier_category%rowtype;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege; end if;
  category_name := btrim(category_name);
  if operation_key is null or category_name is null or length(category_name) not between 1 and 80 then
    raise invalid_parameter_value using message = 'El nombre de la categoría debe tener entre 1 y 80 caracteres.';
  end if;
  select * into strict operation from core.claim_operation(actor, 'create_supplier_category', operation_key::text,
    sha256(convert_to(jsonb_build_array(category_name)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;
  insert into buy.supplier_category (name) values (category_name) returning * into created;
  result := jsonb_build_object('id', created.id, 'name', created.name);
  perform core.confirm_operation_audited(operation.operation_id, result, 'buy.supplier_category', created.id, null,
    jsonb_build_object('name', created.name), 'Creación de categoría de proveedor.');
  return result;
end;
$$;

create function public.set_supplier_categories(operation_key uuid, supplier_id uuid,
  category_ids uuid[], expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'assign_supplier_category', 'directory');
  operation record;
  current_version integer;
  before_categories jsonb;
  after_categories jsonb;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege; end if;
  if operation_key is null or supplier_id is null or category_ids is null or cardinality(category_ids) > 20
    or expected_version is null or expected_version < 0
    or cardinality(category_ids) <> (select count(distinct id) from unnest(category_ids) as ids(id)) then
    raise invalid_parameter_value using message = 'Lista de categorías inválida.';
  end if;
  select supplier.category_version into current_version from buy.supplier as supplier
  where supplier.id = set_supplier_categories.supplier_id and supplier.active for update;
  if not found then raise foreign_key_violation using message = 'El proveedor no está activo.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', category.id, 'name', category.name)
    order by category.name, category.id), '[]'::jsonb) into before_categories
  from buy.supplier_category_link as link join buy.supplier_category as category on category.id = link.category_id
  where link.supplier_id = set_supplier_categories.supplier_id and category.active;
  if cardinality(category_ids) > 0 and (select count(*) from buy.supplier_category as category
      where category.active and category.id = any(set_supplier_categories.category_ids)) <> cardinality(category_ids) then
    raise invalid_parameter_value using message = 'Selecciona categorías activas.';
  end if;
  select * into strict operation from core.claim_operation(actor, 'set_supplier_categories', operation_key::text,
    sha256(convert_to(jsonb_build_array(set_supplier_categories.supplier_id,
      (select coalesce(array_agg(id order by id), '{}'::uuid[]) from unnest(set_supplier_categories.category_ids) as ids(id)),
      set_supplier_categories.expected_version)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;
  if current_version <> set_supplier_categories.expected_version then
    raise serialization_failure using message = 'Las categorías cambiaron; recarga la ficha.';
  end if;

  delete from buy.supplier_category_link as link where link.supplier_id = set_supplier_categories.supplier_id;
  insert into buy.supplier_category_link (supplier_id, category_id)
  select set_supplier_categories.supplier_id, selected.id from unnest(set_supplier_categories.category_ids) as selected(id);
  update buy.supplier as supplier set category_version = supplier.category_version + 1
    where supplier.id = set_supplier_categories.supplier_id returning supplier.category_version into current_version;
  select coalesce(jsonb_agg(jsonb_build_object('id', category.id, 'name', category.name)
    order by category.name, category.id), '[]'::jsonb) into after_categories
  from buy.supplier_category_link as link join buy.supplier_category as category on category.id = link.category_id
  where link.supplier_id = set_supplier_categories.supplier_id and category.active;
  result := jsonb_build_object('supplier_id', set_supplier_categories.supplier_id,
    'category_version', current_version, 'categories', after_categories);
  perform core.confirm_operation_audited(operation.operation_id, result, 'buy.supplier', set_supplier_categories.supplier_id,
    jsonb_build_object('categories', before_categories), jsonb_build_object('categories', after_categories),
    'Actualización de categorías del proveedor.');
  return result;
end;
$$;

revoke all on function public.party_directory(text, text, integer), public.supplier_category_list(),
  public.create_supplier_category(uuid, text), public.set_supplier_categories(uuid, uuid, uuid[], integer)
  from public, anon, authenticated, service_role;
grant execute on function public.party_directory(text, text, integer), public.supplier_category_list(),
  public.create_supplier_category(uuid, text), public.set_supplier_categories(uuid, uuid, uuid[], integer)
  to authenticated;

commit;

begin;

create table inv.sku_supplier (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  sku_id uuid not null references inv.sku(id),
  supplier_id uuid not null references buy.supplier(id),
  active boolean not null default true,
  unique (sku_id, supplier_id)
);
create index sku_supplier_by_supplier on inv.sku_supplier (supplier_id, sku_id) where active;

create table inv.sku_supplier_version (
  sku_id uuid primary key references inv.sku(id),
  version integer not null default 0 check (version >= 0)
);

alter table inv.sku_supplier enable row level security;
alter table inv.sku_supplier_version enable row level security;
revoke all on inv.sku_supplier, inv.sku_supplier_version from public, anon, authenticated, service_role;

insert into sec.permission (module, action, field_scope)
values ('inventory', 'manage_sku_suppliers', 'supplier_link');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and role.code in ('owner', 'administrator', 'inventory')
  and permission.module = 'inventory' and permission.action = 'manage_sku_suppliers'
  and permission.field_scope = 'supplier_link';

create function inv.supplier_link_actor() returns uuid
language sql stable security invoker set search_path = ''
as $$
  select session.user_id
  from sec.current_provider_session() as provider
  cross join lateral sec.active_session(provider.subject, provider.session_id, 'aal2') as session
  where sec.allows_permission(provider.subject, provider.session_id, 'aal2',
    'inventory', 'manage_sku_suppliers', 'supplier_link', null);
$$;
revoke all on function inv.supplier_link_actor() from public, anon, authenticated, service_role;

create or replace function public.inventory_catalog(search_text text default '', page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  categories jsonb;
  products jsonb;
  supplier_options jsonb := '[]'::jsonb;
  can_manage_suppliers boolean := crm.directory_actor('purchasing', 'read_directory', 'directory') is not null
    and inv.supplier_link_actor() is not null;
begin
  if inv.catalog_actor('read_catalog') is null then
    raise insufficient_privilege using message = 'Catálogo no autorizado.';
  end if;
  if search_text is null or length(search_text) > 120 or page_offset is null or page_offset < 0 then
    raise invalid_parameter_value using message = 'Filtros inválidos.';
  end if;

  select coalesce(jsonb_agg(to_jsonb(category) order by category.name, category.id), '[]'::jsonb)
    into categories
  from (select id, name, kind from inv.category where active) as category;

  if can_manage_suppliers then
    select coalesce(jsonb_agg(jsonb_build_object('id', supplier.id, 'name', party.display_name)
      order by party.display_name, supplier.id), '[]'::jsonb)
      into supplier_options
    from buy.supplier as supplier join crm.party as party on party.id = supplier.party_id
    where supplier.active and party.status = 'active';
  end if;

  select coalesce(jsonb_agg(to_jsonb(product) order by product.name, product.id), '[]'::jsonb)
    into products
  from (
    select item.id, item.name, item.description, category.name as category, category.kind,
      coalesce((select jsonb_agg(jsonb_build_object(
        'id', sku.id, 'code', sku.code, 'color', sku.color, 'material', sku.material, 'unit', sku.unit,
        'supplier_ids', case when can_manage_suppliers then coalesce((
          select jsonb_agg(link.supplier_id order by link.supplier_id)
          from inv.sku_supplier as link where link.sku_id = sku.id and link.active
        ), '[]'::jsonb) else '[]'::jsonb end,
        'supplier_version', coalesce((select version.version from inv.sku_supplier_version as version
          where version.sku_id = sku.id), 0)
      ) order by sku.code) from inv.sku as sku where sku.product_id = item.id and sku.active), '[]'::jsonb) as variants
    from inv.product as item join inv.category as category on category.id = item.category_id
    where item.active and category.active
      and (position(lower(btrim(search_text)) in lower(item.name || ' ' || category.name)) > 0
        or exists (select 1 from inv.sku as sku where sku.product_id = item.id and sku.active
          and position(lower(btrim(search_text)) in lower(sku.code)) > 0))
    order by item.name, item.id
    limit 26 offset page_offset
  ) as product;

  return jsonb_build_object(
    'categories', categories,
    'products', case when jsonb_array_length(products) > 25 then products - 25 else products end,
    'has_more', jsonb_array_length(products) > 25,
    'can_create_category', inv.catalog_actor('create_category') is not null,
    'can_create_product', inv.catalog_actor('create_product') is not null,
    'can_create_sku', inv.catalog_actor('create_sku') is not null,
    'can_manage_suppliers', can_manage_suppliers,
    'supplier_options', supplier_options
  );
end;
$$;

create function public.set_inventory_sku_suppliers(
  p_operation_key uuid, p_sku_id uuid, p_supplier_ids jsonb, p_expected_version integer
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := inv.supplier_link_actor();
  operation record;
  current_version integer;
  normalized_ids jsonb;
  result jsonb;
begin
  if actor is null or crm.directory_actor('purchasing', 'read_directory', 'directory') is null then
    raise insufficient_privilege using message = 'No tienes permiso para asociar proveedores.';
  end if;
  if p_operation_key is null or p_sku_id is null or p_supplier_ids is null
    or p_expected_version is null or p_expected_version < 0
    or jsonb_typeof(p_supplier_ids) is distinct from 'array' or jsonb_array_length(p_supplier_ids) > 100
    or exists (select 1 from jsonb_array_elements(p_supplier_ids) as item(value)
      where jsonb_typeof(item.value) <> 'string'
        or item.value #>> '{}' !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
    or (select count(distinct item.value) from jsonb_array_elements_text(p_supplier_ids) as item(value))
      <> jsonb_array_length(p_supplier_ids) then
    raise invalid_parameter_value using message = 'La selección de proveedores no es válida.';
  end if;
  select coalesce(jsonb_agg(value order by value), '[]'::jsonb) into normalized_ids
    from jsonb_array_elements_text(p_supplier_ids) as item(value);

  select * into strict operation from core.claim_operation(actor, 'set_inventory_sku_suppliers',
    p_operation_key::text, sha256(convert_to(jsonb_build_array(p_sku_id, normalized_ids, p_expected_version)::text, 'UTF8')),
    p_operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  perform 1 from inv.sku where id = p_sku_id and active for share;
  if not found then raise invalid_parameter_value using message = 'La variante no está disponible.'; end if;
  insert into inv.sku_supplier_version (sku_id, version) values (p_sku_id, 0) on conflict (sku_id) do nothing;
  select version into current_version from inv.sku_supplier_version where inv.sku_supplier_version.sku_id = p_sku_id for update;
  if current_version <> p_expected_version then raise serialization_failure using message = 'La ficha cambió. Actualiza el catálogo.'; end if;
  if exists (
    select 1 from jsonb_array_elements_text(normalized_ids) as requested(value)
    where not exists (
      select 1 from buy.supplier as supplier join crm.party as party on party.id = supplier.party_id
      where supplier.id = requested.value::uuid and supplier.active and party.status = 'active'
    )
  ) then raise invalid_parameter_value using message = 'Selecciona proveedores activos.'; end if;

  update inv.sku_supplier set active = false
    where inv.sku_supplier.sku_id = p_sku_id and active
      and not (supplier_id::text = any(array(select jsonb_array_elements_text(normalized_ids))));
  insert into inv.sku_supplier (sku_id, supplier_id, active)
    select p_sku_id, item.value::uuid, true from jsonb_array_elements_text(normalized_ids) as item(value)
    on conflict (sku_id, supplier_id) do update set active = true;
  update inv.sku_supplier_version set version = current_version + 1
    where inv.sku_supplier_version.sku_id = p_sku_id;

  result := jsonb_build_object('sku_id', p_sku_id, 'supplier_ids', normalized_ids, 'version', current_version + 1);
  perform core.confirm_operation_audited(operation.operation_id, result, 'inv.sku_supplier', p_sku_id,
    jsonb_build_object('supplier_count', (select count(*) from inv.sku_supplier as link
      where link.sku_id = p_sku_id and link.active), 'version', current_version),
    jsonb_build_object('supplier_count', jsonb_array_length(normalized_ids), 'version', current_version + 1),
    'Actualización de proveedores relacionados a variante de inventario.');
  return result;
end;
$$;

revoke all on function public.inventory_catalog(text, integer),
  public.set_inventory_sku_suppliers(uuid, uuid, jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.inventory_catalog(text, integer),
  public.set_inventory_sku_suppliers(uuid, uuid, jsonb, integer) to authenticated;

commit;

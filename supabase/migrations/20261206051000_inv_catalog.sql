begin;

create schema inv;
revoke all on schema inv from public, anon, authenticated, service_role;

create table inv.category (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  parent_id uuid references inv.category(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  kind text not null check (kind in ('merchandise', 'supply')),
  active boolean not null default true
);
create unique index category_unique_name on inv.category (kind, parent_id, lower(name)) nulls not distinct;

create table inv.product (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  category_id uuid not null references inv.category(id),
  name text not null check (length(btrim(name)) between 1 and 120),
  description text check (length(description) <= 1000),
  active boolean not null default true
);
create index product_catalog_sort on inv.product (name, id);

create table inv.sku (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  product_id uuid not null references inv.product(id),
  code text not null unique check (length(btrim(code)) between 1 and 80),
  color text check (length(color) <= 80),
  material text check (length(material) <= 80),
  capacity_value numeric(18,6),
  capacity_unit text,
  unit text not null check (length(btrim(unit)) between 1 and 24),
  kind text not null check (kind in ('merchandise', 'supply')),
  active boolean not null default true,
  check ((capacity_value is null and capacity_unit is null)
    or (capacity_value > 0 and capacity_unit is not null and btrim(capacity_unit) <> ''))
);
create index sku_by_product on inv.sku (product_id, code);

alter table inv.sku enable row level security;
alter table inv.category enable row level security;
alter table inv.product enable row level security;
revoke all on inv.category, inv.product, inv.sku from public, anon, authenticated, service_role;

insert into sec.permission (module, action, field_scope)
values ('inventory', 'read_catalog', 'public_catalog'),
       ('inventory', 'create_category', 'public_catalog'),
       ('inventory', 'create_product', 'public_catalog'),
       ('inventory', 'create_sku', 'public_catalog');

-- S07 §4: all six standard roles read public catalog; P, A and I manage it.
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role
cross join sec.permission as permission
where role.is_builtin
  and permission.module = 'inventory' and permission.field_scope = 'public_catalog'
  and (permission.action = 'read_catalog' or role.code in ('owner', 'administrator', 'inventory'));

create function inv.catalog_actor(requested_action text)
returns uuid language sql stable security invoker set search_path = ''
as $$
  select session.user_id
  from sec.current_provider_session() as provider
  cross join lateral sec.active_session(provider.subject, provider.session_id, 'aal2') as session
  where sec.allows_permission(provider.subject, provider.session_id, 'aal2',
    'inventory', requested_action, 'public_catalog', null);
$$;

create function public.inventory_catalog(search_text text default '', page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  categories jsonb;
  products jsonb;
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

  select coalesce(jsonb_agg(to_jsonb(product) order by product.name, product.id), '[]'::jsonb)
    into products
  from (
    select item.id, item.name, item.description, category.name as category, category.kind,
      coalesce((select jsonb_agg(jsonb_build_object(
        'id', sku.id, 'code', sku.code, 'color', sku.color, 'material', sku.material, 'unit', sku.unit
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
    'can_create_sku', inv.catalog_actor('create_sku') is not null
  );
end;
$$;

create function public.create_inventory_category(operation_key uuid, category_name text, category_kind text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := inv.catalog_actor('create_category');
  operation record;
  category_id uuid;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'Acción no autorizada.'; end if;
  category_name := btrim(category_name);
  if operation_key is null or category_name is null or length(category_name) not between 1 and 120
     or category_kind is null or category_kind not in ('merchandise', 'supply') then
    raise invalid_parameter_value using message = 'Categoría inválida.';
  end if;

  select * into strict operation from core.claim_operation(
    actor, 'create_inventory_category', operation_key::text,
    sha256(convert_to(jsonb_build_array(category_name, category_kind)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  insert into inv.category (name, kind) values (category_name, category_kind) returning id into category_id;
  result := jsonb_build_object('id', category_id, 'name', category_name);
  perform core.confirm_operation(operation.operation_id, result, 'inv.category', category_id);
  return result;
end;
$$;

create function public.create_inventory_product(operation_key uuid, product_name text, category_id uuid, product_description text default null)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := inv.catalog_actor('create_product');
  operation record;
  product_id uuid;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'Acción no autorizada.'; end if;
  product_name := btrim(product_name);
  product_description := nullif(btrim(product_description), '');
  if operation_key is null or product_name is null or length(product_name) not between 1 and 120
     or category_id is null or length(product_description) > 1000 then
    raise invalid_parameter_value using message = 'Producto inválido.';
  end if;

  select * into strict operation from core.claim_operation(
    actor, 'create_inventory_product', operation_key::text,
    sha256(convert_to(jsonb_build_array(product_name, category_id, product_description)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  perform 1 from inv.category as category where category.id = category_id and category.active for share;
  if not found then raise invalid_parameter_value using message = 'Selecciona una categoría activa.'; end if;
  insert into inv.product (category_id, name, description)
  values (category_id, product_name, product_description) returning id into product_id;
  result := jsonb_build_object('id', product_id, 'name', product_name);
  perform core.confirm_operation(operation.operation_id, result, 'inv.product', product_id);
  return result;
end;
$$;

create function public.create_inventory_sku(
  operation_key uuid, product_id uuid, sku_code text, sku_unit text, sku_color text default null, sku_material text default null
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := inv.catalog_actor('create_sku');
  operation record;
  category_kind text;
  new_id uuid;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'Acción no autorizada.'; end if;
  sku_code := upper(btrim(sku_code));
  sku_unit := btrim(sku_unit);
  sku_color := nullif(btrim(sku_color), '');
  sku_material := nullif(btrim(sku_material), '');
  if operation_key is null or product_id is null or sku_code is null or length(sku_code) not between 1 and 80
     or sku_unit is null or length(sku_unit) not between 1 and 24
     or length(sku_color) > 80 or length(sku_material) > 80 then
    raise invalid_parameter_value using message = 'Variante inválida.';
  end if;

  select * into strict operation from core.claim_operation(
    actor, 'create_inventory_sku', operation_key::text,
    sha256(convert_to(jsonb_build_array(product_id, sku_code, sku_unit, sku_color, sku_material)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  select category.kind into category_kind
  from inv.product as product join inv.category as category on category.id = product.category_id
  where product.id = create_inventory_sku.product_id and product.active and category.active for share of product, category;
  if not found then raise invalid_parameter_value using message = 'Selecciona un producto activo.'; end if;
  insert into inv.sku (product_id, code, unit, color, material, kind)
  values (product_id, sku_code, sku_unit, sku_color, sku_material, category_kind) returning id into new_id;
  result := jsonb_build_object('id', new_id, 'code', sku_code);
  perform core.confirm_operation(operation.operation_id, result, 'inv.sku', new_id);
  return result;
end;
$$;

revoke all on function inv.catalog_actor(text) from public, anon, authenticated, service_role;
revoke all on function public.inventory_catalog(text, integer),
  public.create_inventory_category(uuid, text, text), public.create_inventory_product(uuid, text, uuid, text),
  public.create_inventory_sku(uuid, uuid, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.inventory_catalog(text, integer),
  public.create_inventory_category(uuid, text, text), public.create_inventory_product(uuid, text, uuid, text),
  public.create_inventory_sku(uuid, uuid, text, text, text, text)
  to authenticated;

commit;

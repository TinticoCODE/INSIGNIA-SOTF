begin;

create table inv.sku_policy (
  sku_id uuid primary key references inv.sku(id),
  created_at timestamptz not null default statement_timestamp(),
  minimum_available integer not null default 5 check (minimum_available between 0 and 1000000000),
  version integer not null default 1 check (version > 0)
);
alter table inv.sku_policy enable row level security;
revoke all on inv.sku_policy from public, anon, authenticated, service_role;

insert into sec.permission (module, action, field_scope)
values ('inventory', 'read_stock_minimum', 'public_catalog'),
       ('inventory', 'configure_stock_minimum', 'public_catalog');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and permission.module = 'inventory' and permission.field_scope = 'public_catalog'
  and (permission.action = 'read_stock_minimum'
    or (permission.action = 'configure_stock_minimum' and role.code in ('owner', 'administrator', 'inventory')));

create function public.inventory_minimums()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  entries jsonb;
  can_configure boolean := inv.catalog_actor('configure_stock_minimum') is not null;
begin
  if inv.catalog_actor('read_stock_minimum') is null then raise insufficient_privilege; end if;
  select coalesce(jsonb_agg(to_jsonb(entry) order by entry.code), '[]'::jsonb) into entries
  from (
    select sku.id, sku.code, product.name as product, sku.unit,
      coalesce(policy.minimum_available, 5) as minimum_available,
      coalesce(trunc(sum(balance.quantity) filter (where balance.state = 'available')), 0)::text as available,
      coalesce(trunc(sum(balance.quantity) filter (where balance.state = 'reserved')), 0)::text as reserved,
      coalesce(trunc(sum(balance.quantity) filter (where balance.state = 'quarantine')), 0)::text as quarantine,
      coalesce(policy.version, 0) as version,
      coalesce(sum(balance.quantity) filter (where balance.state = 'available'), 0) <= coalesce(policy.minimum_available, 5) as alert
    from inv.sku as sku
    join inv.product as product on product.id = sku.product_id
    left join inv.sku_policy as policy on policy.sku_id = sku.id
    left join inv.lot as lot on lot.sku_id = sku.id
    left join inv.lot_balance as balance on balance.lot_id = lot.id
    where sku.active and product.active
    group by sku.id, sku.code, product.name, sku.unit, policy.minimum_available, policy.version
  ) as entry;
  return jsonb_build_object('items', entries, 'can_configure', can_configure);
end;
$$;

create function public.set_inventory_minimum(operation_key uuid, sku_id uuid,
  minimum_available integer, expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := inv.catalog_actor('configure_stock_minimum');
  operation record;
  current_minimum integer;
  current_version integer;
  resulting_version integer;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'No tienes permiso para configurar el mínimo.'; end if;
  if operation_key is null or sku_id is null or minimum_available is null or minimum_available not between 0 and 1000000000
    or expected_version is null or expected_version < 0 then
    raise invalid_parameter_value using message = 'El mínimo debe ser un entero no negativo.';
  end if;
  perform 1 from inv.sku as sku join inv.product as product on product.id = sku.product_id
    where sku.id = set_inventory_minimum.sku_id and sku.active and product.active for update of sku;
  if not found then raise foreign_key_violation using message = 'La variante no está activa.'; end if;
  select * into strict operation from core.claim_operation(actor, 'set_inventory_minimum', operation_key::text,
    sha256(convert_to(jsonb_build_array(set_inventory_minimum.sku_id,
      set_inventory_minimum.minimum_available, set_inventory_minimum.expected_version)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;
  select policy.minimum_available, policy.version into current_minimum, current_version
  from inv.sku_policy as policy where policy.sku_id = set_inventory_minimum.sku_id for update;
  current_version := coalesce(current_version, 0);
  if current_version <> expected_version then raise serialization_failure using message = 'El mínimo cambió; recarga la lista.'; end if;
  current_minimum := coalesce(current_minimum, 5);

  resulting_version := current_version + 1;
  insert into inv.sku_policy (sku_id, minimum_available, version)
  values (set_inventory_minimum.sku_id, set_inventory_minimum.minimum_available, resulting_version)
  on conflict on constraint sku_policy_pkey do update
    set minimum_available = excluded.minimum_available, version = excluded.version;
  result := jsonb_build_object('sku_id', set_inventory_minimum.sku_id,
    'minimum_available', set_inventory_minimum.minimum_available, 'version', resulting_version);
  perform core.confirm_operation_audited(operation.operation_id, result, 'inv.sku_policy', sku_id,
    jsonb_build_object('minimum_available', current_minimum, 'version', current_version),
    jsonb_build_object('minimum_available', minimum_available, 'version', resulting_version),
    'Configuración del mínimo disponible de inventario.');
  return result;
end;
$$;

revoke all on function public.inventory_minimums(), public.set_inventory_minimum(uuid,uuid,integer,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.inventory_minimums(), public.set_inventory_minimum(uuid,uuid,integer,integer)
  to authenticated;

commit;

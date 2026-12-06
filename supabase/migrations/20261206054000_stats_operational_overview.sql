begin;

insert into sec.permission (module, action, field_scope)
values ('statistics', 'read_operational_overview', 'operational');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and permission.module = 'statistics'
  and permission.action = 'read_operational_overview' and permission.field_scope = 'operational';

create function public.operational_overview()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  metrics jsonb := '{}'::jsonb;
begin
  if crm.directory_actor('statistics', 'read_operational_overview', 'operational') is null then
    raise insufficient_privilege using message = 'Resumen operativo no autorizado.';
  end if;

  if inv.catalog_actor('read_catalog') is not null then
    metrics := metrics || jsonb_build_object(
      'products', (select count(*)::text from inv.product as product
        join inv.category as category on category.id = product.category_id where product.active and category.active),
      'variants', (select count(*)::text from inv.sku as sku
        join inv.product as product on product.id = sku.product_id
        join inv.category as category on category.id = product.category_id
        where sku.active and product.active and category.active)
    );
  end if;
  if crm.directory_actor('crm', 'read_directory', 'directory') is not null then
    metrics := metrics || jsonb_build_object('customers', (select count(*)::text from crm.customer as customer
      join crm.party as party on party.id = customer.party_id where customer.status = 'active' and party.status = 'active'));
  end if;
  if crm.directory_actor('purchasing', 'read_directory', 'directory') is not null then
    metrics := metrics || jsonb_build_object('suppliers', (select count(*)::text from buy.supplier as supplier
      join crm.party as party on party.id = supplier.party_id where supplier.active and party.status = 'active'));
  end if;

  return jsonb_build_object('metrics', metrics, 'as_of', statement_timestamp());
end;
$$;

revoke all on function public.operational_overview() from public, anon, authenticated, service_role;
grant execute on function public.operational_overview() to authenticated;

commit;

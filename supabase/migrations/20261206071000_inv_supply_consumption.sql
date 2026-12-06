begin;

insert into sec.permission (module, action, field_scope)
values ('inventory', 'consume_supply', 'public_catalog');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and role.code in ('owner', 'administrator', 'inventory', 'production')
  and permission.module = 'inventory' and permission.action = 'consume_supply'
  and permission.field_scope = 'public_catalog';

create function inv.supply_consumer_actor() returns uuid
language sql stable security invoker set search_path = ''
as $$
  select session.user_id
  from sec.current_provider_session() as provider
  cross join lateral sec.active_session(provider.subject, provider.session_id, 'aal2') as session
  where sec.allows_permission(provider.subject, provider.session_id, 'aal2',
    'inventory', 'consume_supply', 'public_catalog', null);
$$;
revoke all on function inv.supply_consumer_actor() from public, anon, authenticated, service_role;

create function inv.validate_stock_move_kind()
returns trigger language plpgsql set search_path = ''
as $$
declare
  sku_kind text;
begin
  if new.event_key not in ('opening', 'issue', 'consume') then
    raise invalid_parameter_value using message = 'Tipo de movimiento inválido.';
  end if;
  select sku.kind into sku_kind from inv.lot as lot join inv.sku as sku on sku.id = lot.sku_id
    where lot.id = new.lot_id;
  if (new.event_key = 'issue' and sku_kind = 'supply')
      or (new.event_key = 'consume' and sku_kind is distinct from 'supply') then
    raise check_violation using message = 'El movimiento no corresponde al tipo de SKU.';
  end if;
  return new;
end;
$$;
create trigger stock_move_kind_guard before insert on inv.stock_move
for each row execute function inv.validate_stock_move_kind();
revoke all on function inv.validate_stock_move_kind() from public, anon, authenticated, service_role;

create or replace function public.inventory_stock(sku_id uuid, page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  balances jsonb;
  moves jsonb;
begin
  if inv.catalog_actor('read_stock') is null then raise insufficient_privilege using message = 'Inventario no autorizado.'; end if;
  if sku_id is null or page_offset is null or page_offset < 0 then raise invalid_parameter_value; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', lot.id, 'code', lot.code, 'state', balance.state,
    'quantity', trunc(balance.quantity)::text) order by lot.received_at, lot.id, balance.state), '[]'::jsonb)
  into balances
  from inv.lot as lot join inv.lot_balance as balance on balance.lot_id = lot.id
  where lot.sku_id = inventory_stock.sku_id and balance.quantity > 0;

  select coalesce(jsonb_agg(to_jsonb(move) order by move.occurred_at desc, move.id desc), '[]'::jsonb)
  into moves
  from (
    select movement.id, lot.code as lot, movement.event_key, movement.from_state, movement.to_state,
      trunc(movement.quantity)::text as quantity, movement.occurred_at
    from inv.stock_move as movement join inv.lot as lot on lot.id = movement.lot_id
    where lot.sku_id = inventory_stock.sku_id
    order by movement.occurred_at desc, movement.id desc limit 26 offset page_offset
  ) as move;

  return jsonb_build_object('balances', balances,
    'moves', case when jsonb_array_length(moves) > 25 then moves - 25 else moves end,
    'has_more', jsonb_array_length(moves) > 25,
    'can_open', inv.catalog_actor('open_stock') is not null,
    'can_issue', inv.catalog_actor('issue_stock') is not null,
    'can_consume', inv.supply_consumer_actor() is not null);
end;
$$;

create function public.consume_inventory_supply(
  p_operation_key uuid, p_sku_id uuid, p_lot_id uuid, p_quantity_text text
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := inv.supply_consumer_actor();
  operation record;
  target_lot inv.lot%rowtype;
  movement_id uuid;
  requested_quantity numeric(18,6);
  before_quantity numeric(18,6);
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'No tienes permiso para consumir insumos.'; end if;
  if p_operation_key is null or p_sku_id is null or p_lot_id is null or p_quantity_text is null
    or p_quantity_text !~ '^[1-9][0-9]{0,11}$' then
    raise invalid_parameter_value using message = 'Cantidad o lote inválido.';
  end if;
  requested_quantity := p_quantity_text::numeric;

  select * into strict operation from core.claim_operation(actor, 'consume_inventory_supply',
    p_operation_key::text,
    sha256(convert_to(jsonb_build_array(p_sku_id, p_lot_id, requested_quantity)::text, 'UTF8')), p_operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  perform 1 from inv.sku as sku join inv.product as product on product.id = sku.product_id
    join inv.category as category on category.id = product.category_id
    where sku.id = p_sku_id and sku.kind = 'supply' and sku.active and product.active and category.active
    for share of sku, product, category;
  if not found then raise invalid_parameter_value using message = 'Selecciona un insumo activo.'; end if;
  select lot.* into target_lot from inv.lot as lot where lot.id = p_lot_id and lot.sku_id = p_sku_id;
  if not found then raise invalid_parameter_value using message = 'El lote no corresponde al insumo.'; end if;

  update inv.lot_balance as balance
    set quantity = balance.quantity - requested_quantity, version = version + 1
    where balance.lot_id = p_lot_id and balance.state = 'available' and balance.quantity >= requested_quantity
    returning balance.quantity + requested_quantity into before_quantity;
  if not found then raise check_violation using message = 'Saldo disponible insuficiente.'; end if;

  insert into inv.stock_move (lot_id, operation_id, event_key, from_state, to_state, quantity, unit_cost)
    values (p_lot_id, operation.operation_id, 'consume', 'available', null, requested_quantity, target_lot.unit_cost)
    returning id into movement_id;
  result := jsonb_build_object('id', movement_id, 'lot_id', p_lot_id, 'quantity', p_quantity_text,
    'remaining', before_quantity - requested_quantity);
  perform core.confirm_operation_audited(operation.operation_id, result, 'inv.stock_move', movement_id,
    jsonb_build_object('available', before_quantity), jsonb_build_object('available', before_quantity - requested_quantity),
    'Consumo confirmado de insumo en inventario.');
  return result;
end;
$$;

revoke all on function public.inventory_stock(uuid, integer),
  public.consume_inventory_supply(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.inventory_stock(uuid, integer),
  public.consume_inventory_supply(uuid, uuid, uuid, text) to authenticated;

commit;

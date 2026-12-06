begin;

create table inv.lot (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  sku_id uuid not null references inv.sku(id),
  code text not null unique check (length(btrim(code)) between 1 and 80),
  received_at timestamptz not null default statement_timestamp(),
  source_kind text not null check (source_kind = 'opening'),
  initial_qty numeric(18,6) not null check (initial_qty > 0 and initial_qty = trunc(initial_qty)),
  unit_cost numeric(24,8) not null check (unit_cost >= 0)
);
create index lot_by_sku on inv.lot (sku_id, received_at, id);

create table inv.lot_balance (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  lot_id uuid not null references inv.lot(id),
  state text not null check (state in ('available', 'reserved', 'quarantine')),
  quantity numeric(18,6) not null check (quantity >= 0 and quantity = trunc(quantity)),
  version integer not null default 1 check (version >= 1),
  unique (lot_id, state)
);

create table inv.stock_move (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  lot_id uuid not null references inv.lot(id),
  operation_id uuid not null references core.operation(id),
  event_key text not null,
  from_state text check (from_state in ('available', 'reserved', 'quarantine')),
  to_state text check (to_state in ('available', 'reserved', 'quarantine')),
  quantity numeric(18,6) not null check (quantity > 0 and quantity = trunc(quantity)),
  unit_cost numeric(24,8) not null check (unit_cost >= 0),
  occurred_at timestamptz not null default statement_timestamp(),
  reverses uuid references inv.stock_move(id),
  unique (operation_id, event_key),
  check (from_state is distinct from to_state)
);
create index stock_move_history on inv.stock_move (lot_id, occurred_at desc, id desc);

create function inv.protect_stock_history()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'El historial de inventario es de solo anexado.' using errcode = '55000';
end;
$$;

create trigger lot_history before update or delete or truncate on inv.lot
for each statement execute function inv.protect_stock_history();
create trigger move_history before update or delete or truncate on inv.stock_move
for each statement execute function inv.protect_stock_history();

alter table inv.lot enable row level security;
alter table inv.lot_balance enable row level security;
alter table inv.stock_move enable row level security;
revoke all on inv.lot, inv.lot_balance, inv.stock_move from public, anon, authenticated, service_role;
revoke all on function inv.protect_stock_history() from public, anon, authenticated, service_role;

insert into sec.permission (module, action, field_scope)
values ('inventory', 'read_stock', 'public_catalog'),
       ('inventory', 'open_stock', 'public_catalog'),
       ('inventory', 'issue_stock', 'public_catalog');

-- Opening requires direct entry of historical cost, which is restricted to the owner.
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and permission.module = 'inventory'
  and (permission.action = 'read_stock'
       or (permission.action = 'issue_stock' and role.code in ('owner', 'administrator', 'inventory'))
       or (permission.action = 'open_stock' and role.code = 'owner'))
  and permission.field_scope = 'public_catalog';

create function public.inventory_stock(sku_id uuid, page_offset integer default 0)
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
    select movement.id, lot.code as lot, movement.from_state, movement.to_state,
      trunc(movement.quantity)::text as quantity, movement.occurred_at
    from inv.stock_move as movement join inv.lot as lot on lot.id = movement.lot_id
    where lot.sku_id = inventory_stock.sku_id
    order by movement.occurred_at desc, movement.id desc limit 26 offset page_offset
  ) as move;

  return jsonb_build_object('balances', balances,
    'moves', case when jsonb_array_length(moves) > 25 then moves - 25 else moves end,
    'has_more', jsonb_array_length(moves) > 25,
    'can_open', inv.catalog_actor('open_stock') is not null,
    'can_issue', inv.catalog_actor('issue_stock') is not null);
end;
$$;

create function public.record_inventory_stock(
  operation_key uuid, movement_kind text, sku_id uuid, quantity_text text,
  lot_id uuid default null, lot_code text default null, unit_cost_cop text default null
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
<<movement_command>>
declare
  actor uuid;
  operation record;
  movement_id uuid;
  target_lot inv.lot%rowtype;
  quantity numeric(18,6);
  cost numeric(24,8);
  result jsonb;
begin
  if movement_kind is null or movement_kind not in ('opening', 'issue') then raise invalid_parameter_value; end if;
  actor := inv.catalog_actor(case movement_kind when 'opening' then 'open_stock' else 'issue_stock' end);
  if actor is null then raise insufficient_privilege using message = 'Movimiento no autorizado.'; end if;
  if operation_key is null or sku_id is null or quantity_text is null or quantity_text !~ '^[1-9][0-9]{0,11}$' then
    raise invalid_parameter_value using message = 'Cantidad inválida.';
  end if;
  quantity := quantity_text::numeric;
  if movement_kind = 'opening' then
    lot_code := upper(btrim(lot_code));
    if lot_id is not null or lot_code is null or length(lot_code) not between 1 and 80
       or unit_cost_cop is null or unit_cost_cop !~ '^(0|[1-9][0-9]{0,15})$' then
      raise invalid_parameter_value using message = 'Lote o costo inicial inválido.';
    end if;
    cost := unit_cost_cop::numeric;
  elsif lot_id is null or lot_code is not null or unit_cost_cop is not null then
    raise invalid_parameter_value using message = 'Selecciona un lote disponible.';
  end if;

  select * into strict operation from core.claim_operation(
    actor, 'record_inventory_stock', operation_key::text,
    sha256(convert_to(jsonb_build_array(movement_kind, sku_id, quantity, lot_id, lot_code, cost)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  perform 1 from inv.sku as item join inv.product as product on product.id = item.product_id
    join inv.category as category on category.id = product.category_id
    where item.id = record_inventory_stock.sku_id and item.active and product.active and category.active
    for share of item, product, category;
  if not found then raise invalid_parameter_value using message = 'Variante inactiva o inexistente.'; end if;

  if movement_kind = 'opening' then
    insert into inv.lot (sku_id, code, source_kind, initial_qty, unit_cost)
      values (sku_id, lot_code, 'opening', quantity, cost) returning * into target_lot;
    insert into inv.lot_balance (lot_id, state, quantity) values (target_lot.id, 'available', quantity);
  else
    select lot.* into target_lot from inv.lot as lot
      where lot.id = record_inventory_stock.lot_id and lot.sku_id = record_inventory_stock.sku_id;
    if not found then raise invalid_parameter_value using message = 'Lote no pertenece a la variante.'; end if;
    -- The conditional update locks the row and rechecks its balance after concurrent updates.
    update inv.lot_balance as balance
      set quantity = balance.quantity - movement_command.quantity, version = version + 1
      where balance.lot_id = target_lot.id and balance.state = 'available'
        and balance.quantity >= movement_command.quantity;
    if not found then raise check_violation using message = 'Saldo disponible insuficiente.'; end if;
  end if;

  insert into inv.stock_move (lot_id, operation_id, event_key, from_state, to_state, quantity, unit_cost)
  values (target_lot.id, operation.operation_id, movement_kind,
    case when movement_kind = 'issue' then 'available' end,
    case when movement_kind = 'opening' then 'available' end,
    quantity, target_lot.unit_cost) returning id into movement_id;

  result := jsonb_build_object('id', movement_id, 'lot_id', target_lot.id, 'quantity', quantity_text);
  perform core.confirm_operation(operation.operation_id, result, 'inv.stock_move', movement_id);
  return result;
end;
$$;

revoke all on function public.inventory_stock(uuid, integer),
  public.record_inventory_stock(uuid, text, uuid, text, uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.inventory_stock(uuid, integer),
  public.record_inventory_stock(uuid, text, uuid, text, uuid, text, text)
  to authenticated;

commit;

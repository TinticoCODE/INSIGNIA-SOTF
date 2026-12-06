begin;

create table core.policy_version (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  policy_key text not null check (btrim(policy_key) <> ''),
  version integer not null check (version > 0),
  effective_at timestamptz not null,
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  approved_by uuid references sec.app_user(id),
  supersedes uuid references core.policy_version(id),
  unique (policy_key, version),
  unique (policy_key, effective_at),
  check (supersedes is distinct from id)
);

-- This cut stores drafts only. A future confirmation requires an approved policy.
create table buy.purchase_order (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  supplier_id uuid not null references buy.supplier(id),
  number text not null unique,
  currency_id uuid not null references core.currency(id),
  commercial_state text not null default 'draft' check (commercial_state = 'draft'),
  financial_state text not null default 'uncommitted' check (financial_state = 'uncommitted'),
  logistic_state text not null default 'not_received' check (logistic_state = 'not_received'),
  incoterm text,
  expected_at timestamptz,
  version integer not null default 1 check (version > 0),
  policy_id uuid references core.policy_version(id),
  check (commercial_state = 'draft' or policy_id is not null)
);
create index purchase_draft_recent on buy.purchase_order (created_at desc, id desc);

create table buy.purchase_line (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  order_id uuid not null references buy.purchase_order(id),
  sku_id uuid not null references inv.sku(id),
  offer_id uuid not null references buy.offer(id),
  ordered_qty numeric(18,6) not null check (ordered_qty > 0 and ordered_qty = trunc(ordered_qty)),
  cancelled_qty numeric(18,6) not null default 0 check (cancelled_qty = 0),
  unit_price numeric(24,8) not null check (unit_price >= 0),
  moq_snapshot numeric(18,6) not null check (moq_snapshot > 0 and moq_snapshot = trunc(moq_snapshot)),
  unique (order_id, sku_id)
);
create sequence buy.purchase_draft_number;

alter table core.policy_version enable row level security;
alter table buy.purchase_order enable row level security;
alter table buy.purchase_line enable row level security;
revoke all on core.policy_version, buy.purchase_order, buy.purchase_line from public, anon, authenticated, service_role;
revoke all on sequence buy.purchase_draft_number from public, anon, authenticated, service_role;

insert into sec.permission (module, action, field_scope)
values ('purchasing', 'read_drafts', 'order'), ('purchasing', 'read_drafts', 'cost'),
       ('purchasing', 'create_draft', 'cost');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and permission.module = 'purchasing' and (
  (permission.action = 'read_drafts' and permission.field_scope = 'order'
    and role.code in ('owner', 'administrator', 'inventory', 'accounting'))
  or (permission.action = 'read_drafts' and permission.field_scope = 'cost' and role.code in ('owner', 'accounting'))
  or (permission.action = 'create_draft' and permission.field_scope = 'cost' and role.code = 'owner'));

create function public.purchase_draft_list(page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  rows jsonb;
  can_price boolean := crm.directory_actor('purchasing', 'read_drafts', 'cost') is not null;
begin
  if crm.directory_actor('purchasing', 'read_drafts', 'order') is null then raise insufficient_privilege; end if;
  if page_offset is null or page_offset < 0 then raise invalid_parameter_value; end if;
  select coalesce(jsonb_agg(to_jsonb(entry) order by entry.created_at desc, entry.id desc), '[]'::jsonb) into rows
  from (
    select purchase.id, purchase.number, purchase.created_at, party.display_name as supplier, currency.code as currency,
      case when can_price then (
        select trim_scale(sum(line.ordered_qty * line.unit_price))::text
        from buy.purchase_line as line where line.order_id = purchase.id
      ) end as estimate,
      (select jsonb_agg(jsonb_build_object('sku', sku.code, 'quantity', trunc(line.ordered_qty)::text) order by sku.code)
       from buy.purchase_line as line join inv.sku as sku on sku.id = line.sku_id where line.order_id = purchase.id) as lines
    from buy.purchase_order as purchase
    join buy.supplier as supplier on supplier.id = purchase.supplier_id
    join crm.party as party on party.id = supplier.party_id
    join core.currency as currency on currency.id = purchase.currency_id
    where purchase.commercial_state = 'draft'
    order by purchase.created_at desc, purchase.id desc limit 26 offset page_offset
  ) as entry;
  return jsonb_build_object('drafts', case when jsonb_array_length(rows) > 25 then rows - 25 else rows end,
    'has_more', jsonb_array_length(rows) > 25,
    'can_create', crm.directory_actor('purchasing', 'create_draft', 'cost') is not null);
end;
$$;

create function public.create_purchase_draft(operation_key uuid, requested_lines jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'create_draft', 'cost');
  operation record;
  selected record;
  purchase_id uuid;
  purchase_number text;
  sorted_lines jsonb;
  price_snapshots jsonb;
  supplier uuid;
  currency uuid;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege; end if;
  if operation_key is null or jsonb_typeof(requested_lines) is distinct from 'array' then raise invalid_parameter_value; end if;
  if jsonb_array_length(requested_lines) not between 1 and 50 then raise invalid_parameter_value; end if;
  if exists (
    select 1 from jsonb_array_elements(requested_lines) as line
    where jsonb_typeof(line) <> 'object'
      or coalesce(line->>'offer_id', '') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or coalesce(line->>'quantity', '') !~ '^[1-9][0-9]{0,11}$'
  ) then raise invalid_parameter_value; end if;
  if (select count(distinct line->>'offer_id') from jsonb_array_elements(requested_lines) as line)
    <> jsonb_array_length(requested_lines) then raise invalid_parameter_value using message = 'No repitas una oferta.'; end if;
  select jsonb_agg(jsonb_build_object('offer_id', line->>'offer_id', 'quantity', (line->>'quantity')::numeric) order by line->>'offer_id')
  into sorted_lines from jsonb_array_elements(requested_lines) as line;

  select * into strict operation from core.claim_operation(actor, 'create_purchase_draft', operation_key::text,
    sha256(convert_to(sorted_lines::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  -- Freeze identifiers and price tiers selected on this database statement, in offer order.
  price_snapshots := '[]';
  for selected in
    select offer.id as offer_id, offer.sku_id, offer.supplier_id, offer.currency_id, offer.moq,
           (line->>'quantity')::numeric as quantity, tier.unit_price
    from jsonb_array_elements(sorted_lines) as line
    join buy.offer as offer on offer.id = (line->>'offer_id')::uuid
    join buy.supplier as vendor on vendor.id = offer.supplier_id
    join crm.party as party on party.id = vendor.party_id
    join core.currency as quote_currency on quote_currency.id = offer.currency_id
    join inv.sku as sku on sku.id = offer.sku_id
    join inv.product as product on product.id = sku.product_id
    join inv.category as category on category.id = product.category_id
    cross join lateral (
      select candidate.unit_price from buy.offer_tier as candidate
      where candidate.offer_id = offer.id and candidate.min_qty <= (line->>'quantity')::numeric
      order by candidate.min_qty desc limit 1
    ) as tier
    where offer.valid_until > statement_timestamp() and vendor.active and party.status = 'active'
      and sku.active and product.active and category.active and quote_currency.active
      and (line->>'quantity')::numeric >= offer.moq
      and (offer.available_qty is null or (line->>'quantity')::numeric <= offer.available_qty)
    order by offer.id
    for share of offer, vendor, party, quote_currency, sku, product, category
  loop
    if supplier is null then
      supplier := selected.supplier_id;
      currency := selected.currency_id;
    elsif supplier <> selected.supplier_id or currency <> selected.currency_id then
      raise invalid_parameter_value using message = 'Usa ofertas del mismo proveedor y moneda.';
    end if;
    price_snapshots := price_snapshots || jsonb_build_array(to_jsonb(selected));
  end loop;
  if jsonb_array_length(price_snapshots) <> jsonb_array_length(sorted_lines) then
    raise invalid_parameter_value using message = 'Revisa vigencia, disponibilidad y cantidad mínima.';
  end if;
  if (select count(distinct line->>'sku_id') from jsonb_array_elements(price_snapshots) as line)
    <> jsonb_array_length(price_snapshots) then raise invalid_parameter_value using message = 'No repitas un SKU.'; end if;

  purchase_number := 'BC-' || nextval('buy.purchase_draft_number')::text;
  insert into buy.purchase_order (supplier_id, number, currency_id)
    values (supplier, purchase_number, currency) returning id into purchase_id;
  insert into buy.purchase_line (order_id, sku_id, offer_id, ordered_qty, unit_price, moq_snapshot)
    select purchase_id, (line->>'sku_id')::uuid, (line->>'offer_id')::uuid, (line->>'quantity')::numeric,
      (line->>'unit_price')::numeric, (line->>'moq')::numeric
    from jsonb_array_elements(price_snapshots) as line;
  result := jsonb_build_object('id', purchase_id, 'number', purchase_number);
  perform core.confirm_operation(operation.operation_id, result, 'buy.purchase_order', purchase_id);
  return result;
end;
$$;

revoke all on function public.purchase_draft_list(integer), public.create_purchase_draft(uuid, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.purchase_draft_list(integer), public.create_purchase_draft(uuid, jsonb) to authenticated;

commit;

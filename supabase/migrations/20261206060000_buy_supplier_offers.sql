begin;

create table buy.offer (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  supplier_id uuid not null references buy.supplier(id),
  sku_id uuid not null references inv.sku(id),
  currency_id uuid not null references core.currency(id),
  quoted_at timestamptz not null default statement_timestamp(),
  valid_until timestamptz check (valid_until > quoted_at),
  available_qty numeric(18,6) check (available_qty >= 0 and available_qty = trunc(available_qty)),
  moq numeric(18,6) not null check (moq > 0 and moq = trunc(moq)),
  lead_days integer check (lead_days between 0 and 3650)
);
create table buy.offer_tier (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  offer_id uuid not null references buy.offer(id),
  min_qty numeric(18,6) not null check (min_qty > 0 and min_qty = trunc(min_qty)),
  unit_price numeric(24,8) not null check (unit_price >= 0),
  unique (offer_id, min_qty)
);
create index offer_history on buy.offer (quoted_at desc, id desc);
create index offer_sku_supplier on buy.offer (sku_id, supplier_id, quoted_at desc);

alter table buy.offer enable row level security;
alter table buy.offer_tier enable row level security;
revoke all on buy.offer, buy.offer_tier from public, anon, authenticated, service_role;

insert into sec.permission (module, action, field_scope)
values ('purchasing', 'read_offers', 'offer'), ('purchasing', 'read_offers', 'cost'),
       ('purchasing', 'create_offer', 'cost');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and permission.module = 'purchasing' and (
  (permission.action = 'read_offers' and permission.field_scope = 'offer'
    and role.code in ('owner', 'administrator', 'inventory', 'accounting'))
  or (permission.action = 'read_offers' and permission.field_scope = 'cost' and role.code in ('owner', 'accounting'))
  or (permission.action = 'create_offer' and permission.field_scope = 'cost' and role.code = 'owner'));

create function public.purchase_offer_catalog(search_text text default '', quantity_text text default '1', page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  offers jsonb;
  suppliers jsonb := '[]';
  skus jsonb := '[]';
  units numeric;
  show_cost boolean := crm.directory_actor('purchasing', 'read_offers', 'cost') is not null;
  can_create boolean := crm.directory_actor('purchasing', 'create_offer', 'cost') is not null;
begin
  if crm.directory_actor('purchasing', 'read_offers', 'offer') is null then raise insufficient_privilege; end if;
  if search_text is null or length(search_text) > 160 or page_offset is null or page_offset < 0
    or quantity_text is null or quantity_text !~ '^[1-9][0-9]{0,11}$' then raise invalid_parameter_value; end if;
  units := quantity_text::numeric;

  select coalesce(jsonb_agg(to_jsonb(entry) order by entry.quoted_at desc, entry.id desc), '[]') into offers
  from (
    select offer.id, party.display_name as supplier, sku.code as sku, currency.code as currency,
      offer.quoted_at, offer.valid_until, trunc(offer.moq)::text as moq,
      trunc(offer.available_qty)::text as available_qty, offer.lead_days,
      case when offer.valid_until is null then 'unverified'
        when statement_timestamp() >= offer.valid_until then 'expired'
        when not supplier.active or party.status <> 'active' or not sku.active then 'inactive'
        when units < offer.moq then 'below_moq'
        when offer.available_qty is not null and units > offer.available_qty then 'insufficient'
        else 'eligible' end as status,
      case when show_cost then trim_scale(price.unit_price)::text end as unit_price
    from buy.offer as offer
    join buy.supplier as supplier on supplier.id = offer.supplier_id
    join crm.party as party on party.id = supplier.party_id
    join inv.sku as sku on sku.id = offer.sku_id
    join core.currency as currency on currency.id = offer.currency_id
    left join lateral (
      select tier.unit_price from buy.offer_tier as tier
      where show_cost and offer.valid_until > statement_timestamp() and supplier.active and party.status = 'active'
        and sku.active and units >= offer.moq and (offer.available_qty is null or units <= offer.available_qty)
        and tier.offer_id = offer.id and tier.min_qty <= units
      order by tier.min_qty desc limit 1
    ) as price on true
    where position(lower(btrim(search_text)) in lower(party.display_name || ' ' || sku.code)) > 0
    order by offer.quoted_at desc, offer.id desc limit 26 offset page_offset
  ) as entry;

  if can_create then
    select coalesce(jsonb_agg(to_jsonb(item) order by item.name), '[]') into suppliers from (
      select supplier.id, party.display_name as name, currency.code as currency
      from buy.supplier as supplier join crm.party as party on party.id = supplier.party_id
      join core.currency as currency on currency.id = supplier.currency_id
      where supplier.active and party.status = 'active' and currency.active
      order by party.display_name, supplier.id
    ) as item;
    select coalesce(jsonb_agg(to_jsonb(item) order by item.code), '[]') into skus from (
      select sku.id, sku.code, product.name
      from inv.sku as sku join inv.product as product on product.id = sku.product_id
      join inv.category as category on category.id = product.category_id
      where sku.active and product.active and category.active order by sku.code, sku.id
    ) as item;
  end if;
  return jsonb_build_object('offers', case when jsonb_array_length(offers) > 25 then offers - 25 else offers end,
    'has_more', jsonb_array_length(offers) > 25, 'show_cost', show_cost,
    'can_create', can_create, 'suppliers', suppliers, 'skus', skus);
end;
$$;

create function public.create_purchase_offer(
  operation_key uuid, supplier_id uuid, sku_id uuid, moq_text text, tiers jsonb,
  valid_through date default null, available_text text default null, lead_days integer default null
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'create_offer', 'cost');
  operation record;
  selected_currency uuid;
  selected_currency_code text;
  offer_id uuid;
  expiry timestamptz;
  sorted_tiers jsonb;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege; end if;
  if operation_key is null or supplier_id is null or sku_id is null or moq_text is null
    or moq_text !~ '^[1-9][0-9]{0,11}$'
    or (available_text is not null and available_text !~ '^(0|[1-9][0-9]{0,11})$')
    or (lead_days is not null and lead_days not between 0 and 3650)
    or jsonb_typeof(tiers) is distinct from 'array' then raise invalid_parameter_value; end if;
  if jsonb_array_length(tiers) not between 1 and 20 then raise invalid_parameter_value; end if;
  if exists (select 1 from jsonb_array_elements(tiers) as tier
    where jsonb_typeof(tier) <> 'object'
      or coalesce(tier->>'minimum', '') !~ '^[1-9][0-9]{0,11}$'
      or coalesce(tier->>'price', '') !~ '^(0|[1-9][0-9]{0,15})([.][0-9]{1,8})?$') then raise invalid_parameter_value; end if;
  if (select min((tier->>'minimum')::numeric) from jsonb_array_elements(tiers) as tier) <> moq_text::numeric
    or (select count(distinct tier->>'minimum') from jsonb_array_elements(tiers) as tier) <> jsonb_array_length(tiers) then
    raise invalid_parameter_value using message = 'La primera escala debe coincidir con la cantidad mínima y las escalas deben ser únicas.';
  end if;
  if valid_through is not null then
    expiry := (valid_through + 1)::timestamp at time zone 'America/Bogota';
  end if;

  select jsonb_agg(jsonb_build_object('minimum', (tier->>'minimum')::numeric,
    'price', trim_scale((tier->>'price')::numeric)) order by (tier->>'minimum')::numeric)
  into sorted_tiers from jsonb_array_elements(tiers) as tier;

  select * into strict operation from core.claim_operation(actor, 'create_purchase_offer', operation_key::text,
    sha256(convert_to(jsonb_build_array(supplier_id, sku_id, moq_text, sorted_tiers, valid_through, available_text, lead_days)::text, 'UTF8')),
    operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;
  if expiry <= statement_timestamp() then raise invalid_parameter_value using message = 'La fecha de vencimiento ya pasó.'; end if;

  select currency.id, currency.code into selected_currency, selected_currency_code
  from buy.supplier as supplier join crm.party as party on party.id = supplier.party_id
  join core.currency as currency on currency.id = supplier.currency_id
  where supplier.id = create_purchase_offer.supplier_id and supplier.active and party.status = 'active' and currency.active
  for share of supplier, party, currency;
  if not found then raise invalid_parameter_value using message = 'Proveedor no disponible.'; end if;
  if selected_currency_code = 'COP' and exists (
    select 1 from jsonb_array_elements(sorted_tiers) as tier where (tier->>'price')::numeric <> trunc((tier->>'price')::numeric)
  ) then raise invalid_parameter_value using message = 'El precio en COP debe ser entero.'; end if;
  perform 1 from inv.sku as sku join inv.product as product on product.id = sku.product_id
    join inv.category as category on category.id = product.category_id
    where sku.id = create_purchase_offer.sku_id and sku.active and product.active and category.active
    for share of sku, product, category;
  if not found then raise invalid_parameter_value using message = 'SKU no disponible.'; end if;

  insert into buy.offer (supplier_id, sku_id, currency_id, valid_until, available_qty, moq, lead_days)
  values (supplier_id, sku_id, selected_currency, expiry, available_text::numeric, moq_text::numeric, lead_days)
  returning id into offer_id;
  insert into buy.offer_tier (offer_id, min_qty, unit_price)
  select offer_id, (tier->>'minimum')::numeric, (tier->>'price')::numeric from jsonb_array_elements(sorted_tiers) as tier;

  result := jsonb_build_object('id', offer_id);
  perform core.confirm_operation(operation.operation_id, result, 'buy.offer', offer_id);
  return result;
end;
$$;

revoke all on function public.purchase_offer_catalog(text, text, integer),
  public.create_purchase_offer(uuid, uuid, uuid, text, jsonb, date, text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.purchase_offer_catalog(text, text, integer),
  public.create_purchase_offer(uuid, uuid, uuid, text, jsonb, date, text, integer)
  to authenticated;

commit;

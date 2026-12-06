begin;

create schema crm;
create schema buy;
revoke all on schema crm, buy from public, anon, authenticated, service_role;

create table core.currency (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  code text not null unique check (code ~ '^[A-Z]{3}$'),
  name text not null check (btrim(name) <> ''),
  active boolean not null default true
);
insert into core.currency (code, name) values ('COP', 'Peso colombiano'), ('USD', 'Dólar estadounidense'), ('CNY', 'Yuan chino');

create table crm.party (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  party_type text not null check (party_type in ('person', 'company')),
  display_name text not null check (length(btrim(display_name)) between 1 and 160),
  legal_name text check (length(legal_name) <= 160),
  country_code text not null check (country_code ~ '^[A-Z]{2}$'),
  status text not null default 'active' check (status in ('active', 'inactive', 'merged')),
  merged_into uuid references crm.party(id),
  check (merged_into is distinct from id),
  check ((status = 'merged') = (merged_into is not null))
);
create index party_display_name on crm.party (lower(display_name), id);

create table crm.contact (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  party_id uuid not null references crm.party(id),
  kind text not null check (kind in ('phone', 'email')),
  value text not null check (length(value) between 1 and 254),
  normalized_value text not null check (length(normalized_value) between 1 and 254),
  is_primary boolean not null default true,
  label text,
  unique (party_id, kind, normalized_value)
);
create unique index contact_primary_kind on crm.contact (party_id, kind) where is_primary;

create table crm.customer (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  party_id uuid not null unique references crm.party(id),
  status text not null default 'active' check (status in ('active', 'inactive')),
  special_date date,
  notes text
);

create table buy.supplier (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  party_id uuid not null unique references crm.party(id),
  origin text not null check (origin ~ '^[A-Z]{2}$'),
  currency_id uuid not null references core.currency(id),
  lead_days integer check (lead_days between 0 and 3650),
  payment_terms text,
  active boolean not null default true
);

alter table core.currency enable row level security;
alter table crm.party enable row level security;
alter table crm.contact enable row level security;
alter table crm.customer enable row level security;
alter table buy.supplier enable row level security;
revoke all on core.currency, crm.party, crm.contact, crm.customer, buy.supplier
  from public, anon, authenticated, service_role;

insert into sec.permission (module, action, field_scope)
values ('crm', 'read_directory', 'directory'), ('crm', 'create_party', 'directory'), ('crm', 'read_directory', 'contact'),
       ('purchasing', 'read_directory', 'directory'), ('purchasing', 'create_party', 'directory'), ('purchasing', 'read_directory', 'contact');

-- Only approved management roles receive contact access. Broader roles get restricted projections.
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and (
  (permission.module = 'crm' and (
     role.code in ('owner', 'administrator', 'sales') or
     (permission.action = 'read_directory' and permission.field_scope = 'directory' and role.code = 'accounting')))
  or (permission.module = 'purchasing' and (
     role.code in ('owner', 'administrator') or
     (permission.action = 'read_directory' and permission.field_scope = 'directory' and role.code in ('inventory', 'accounting'))))
);

create function crm.directory_actor(requested_module text, requested_action text, requested_field text)
returns uuid language sql stable security invoker set search_path = ''
as $$
  select session.user_id
  from sec.current_provider_session() as provider
  cross join lateral sec.active_session(provider.subject, provider.session_id, 'aal2') as session
  where sec.allows_permission(provider.subject, provider.session_id, 'aal2',
    requested_module, requested_action, requested_field, null);
$$;

create function public.party_directory(directory_kind text, search_text text default '', page_offset integer default 0)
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
      currency.code as currency,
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
    'has_more', jsonb_array_length(people) > 25, 'can_create', crm.directory_actor(area, 'create_party', 'directory') is not null);
end;
$$;

create function public.create_directory_party(
  operation_key uuid, directory_kind text, party_type text, party_name text, country_code text,
  phone text default null, email text default null, currency_code text default null
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  area text;
  actor uuid;
  operation record;
  created_party uuid;
  profile_id uuid;
  selected_currency uuid;
  phone_normalized text;
  result jsonb;
begin
  area := case directory_kind when 'customer' then 'crm' when 'supplier' then 'purchasing' end;
  if area is null then raise invalid_parameter_value; end if;
  actor := crm.directory_actor(area, 'create_party', 'directory');
  if actor is null then raise insufficient_privilege; end if;
  party_name := btrim(party_name);
  country_code := upper(btrim(country_code));
  email := lower(nullif(btrim(email), ''));
  phone := nullif(btrim(phone), '');
  phone_normalized := regexp_replace(phone, '[^0-9]', '', 'g');
  if operation_key is null or party_type is null or party_type not in ('person', 'company')
     or party_name is null or length(party_name) not between 1 and 160
     or country_code is null or country_code !~ '^[A-Z]{2}$'
     or (phone is not null and (phone !~ '^[+0-9 ().-]{7,32}$' or length(phone_normalized) not between 7 and 15))
     or (email is not null and (length(email) > 254 or email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')) then
    raise invalid_parameter_value using message = 'Datos de tercero inválidos.';
  end if;
  if directory_kind = 'supplier' then
    select id into selected_currency from core.currency where code = currency_code and active;
    if not found then raise invalid_parameter_value using message = 'Selecciona una moneda disponible.'; end if;
  elsif currency_code is not null then
    raise invalid_parameter_value;
  end if;

  select * into strict operation from core.claim_operation(actor, 'create_' || directory_kind, operation_key::text,
    sha256(convert_to(jsonb_build_array(party_type, party_name, country_code, phone_normalized, email, currency_code)::text, 'UTF8')),
    operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array(directory_kind, lower(party_name), country_code)::text, 0));
  if exists (
    select 1 from crm.party as party
    join crm.contact as contact on contact.party_id = party.id
    where party.status <> 'merged' and lower(party.display_name) = lower(party_name)
      and party.country_code = create_directory_party.country_code
      and ((contact.kind = 'phone' and contact.normalized_value = phone_normalized)
        or (contact.kind = 'email' and contact.normalized_value = email))
      and (case directory_kind when 'customer' then exists (select 1 from crm.customer where party_id = party.id)
          else exists (select 1 from buy.supplier where party_id = party.id) end)
  ) then
    raise unique_violation using message = 'Posible registro duplicado.';
  end if;

  insert into crm.party (party_type, display_name, country_code)
  values (party_type, party_name, country_code) returning id into created_party;
  insert into crm.contact (party_id, kind, value, normalized_value)
  select created_party, contact.kind, contact.value, contact.normalized
  from (values ('phone', phone, phone_normalized), ('email', email, email)) as contact(kind, value, normalized)
  where contact.value is not null;

  if directory_kind = 'customer' then
    insert into crm.customer (party_id) values (created_party) returning id into profile_id;
  else
    insert into buy.supplier (party_id, origin, currency_id)
    values (created_party, country_code, selected_currency) returning id into profile_id;
  end if;

  -- Names and contact details do not flow into operation results or audit payloads.
  result := jsonb_build_object('id', profile_id);
  perform core.confirm_operation(operation.operation_id, result,
    case directory_kind when 'customer' then 'crm.customer' else 'buy.supplier' end, profile_id);
  return result;
end;
$$;

revoke all on function crm.directory_actor(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.party_directory(text, text, integer),
  public.create_directory_party(uuid, text, text, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.party_directory(text, text, integer),
  public.create_directory_party(uuid, text, text, text, text, text, text, text) to authenticated;

commit;

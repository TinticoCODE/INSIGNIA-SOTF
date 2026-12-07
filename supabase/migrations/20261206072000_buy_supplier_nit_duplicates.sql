begin;

create table crm.party_identifier (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  party_id uuid not null references crm.party(id),
  kind text not null check (kind = 'NIT'),
  normalized_value text not null check (normalized_value ~ '^[0-9]{5,15}$'),
  country_code text not null check (country_code ~ '^[A-Z]{2}$')
);
create index party_identifier_duplicate_lookup
  on crm.party_identifier (country_code, kind, normalized_value, party_id);
alter table crm.party_identifier enable row level security;
revoke all on crm.party_identifier from public, anon, authenticated, service_role;

create function public.create_supplier_with_nit(
  operation_key uuid,
  party_type text,
  party_name text,
  country_code text,
  phone text,
  email text,
  currency_code text,
  nit_text text,
  duplicate_reviewed boolean
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'create_party', 'directory');
  operation record;
  created_party uuid;
  supplier_id uuid;
  selected_currency uuid;
  normalized_phone text;
  normalized_nit text;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'No tienes permiso para registrar proveedores.'; end if;
  party_name := btrim(party_name);
  country_code := upper(btrim(country_code));
  email := lower(nullif(btrim(email), ''));
  phone := nullif(btrim(phone), '');
  normalized_phone := regexp_replace(phone, '[^0-9]', '', 'g');
  nit_text := nullif(btrim(nit_text), '');
  normalized_nit := case when nit_text is null then null else regexp_replace(nit_text, '[^0-9]', '', 'g') end;

  if operation_key is null or duplicate_reviewed is null
     or party_type is null or party_type not in ('person', 'company')
     or party_name is null or length(party_name) not between 1 and 160
     or country_code is null or country_code !~ '^[A-Z]{2}$'
     or (phone is not null and (phone !~ '^[+0-9 ().-]{7,32}$' or length(normalized_phone) not between 7 and 15))
     or (email is not null and (length(email) > 254 or email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
     or (nit_text is not null and (country_code <> 'CO' or party_type <> 'company'
       or nit_text !~ '^[0-9 .-]{5,24}$' or normalized_nit !~ '^[0-9]{5,15}$')) then
    raise invalid_parameter_value using message = 'Datos del proveedor inválidos.';
  end if;

  select id into selected_currency from core.currency where code = currency_code and active;
  if not found then raise invalid_parameter_value using message = 'Selecciona una moneda disponible.'; end if;

  select * into strict operation from core.claim_operation(actor, 'create_supplier_with_nit', operation_key::text,
    sha256(convert_to(jsonb_build_array(party_type, party_name, country_code, normalized_phone, email,
      currency_code, normalized_nit)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  if normalized_nit is not null then
    perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array('supplier_nit', country_code, normalized_nit)::text, 0));
    if exists (
      select 1 from crm.party_identifier as identifier
      join crm.party as party on party.id = identifier.party_id and party.status <> 'merged'
      join buy.supplier as supplier on supplier.party_id = party.id
      where identifier.country_code = create_supplier_with_nit.country_code
        and identifier.kind = 'NIT' and identifier.normalized_value = normalized_nit
    ) and not duplicate_reviewed then
      raise exception using errcode = 'P1001', message = 'Revisión de posible proveedor duplicado requerida.';
    end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(jsonb_build_array('supplier_contact', lower(party_name), country_code)::text, 0));
  if exists (
    select 1 from crm.party as party
    join crm.contact as contact on contact.party_id = party.id
    join buy.supplier as supplier on supplier.party_id = party.id
    where party.status <> 'merged' and lower(party.display_name) = lower(party_name)
      and party.country_code = create_supplier_with_nit.country_code
      and ((contact.kind = 'phone' and contact.normalized_value = normalized_phone)
        or (contact.kind = 'email' and contact.normalized_value = email))
  ) then
    raise unique_violation using message = 'Posible registro duplicado.';
  end if;

  insert into crm.party (party_type, display_name, country_code)
    values (party_type, party_name, country_code) returning id into created_party;
  insert into crm.contact (party_id, kind, value, normalized_value)
    select created_party, contact.kind, contact.value, contact.normalized
    from (values ('phone', phone, normalized_phone), ('email', email, email)) as contact(kind, value, normalized)
    where contact.value is not null;
  insert into buy.supplier (party_id, origin, currency_id)
    values (created_party, country_code, selected_currency) returning id into supplier_id;
  if normalized_nit is not null then
    insert into crm.party_identifier (party_id, kind, normalized_value, country_code)
      values (created_party, 'NIT', normalized_nit, country_code);
  end if;

  result := jsonb_build_object('id', supplier_id);
  perform core.confirm_operation(operation.operation_id, result, 'buy.supplier', supplier_id);
  return result;
end;
$$;

revoke all on function public.create_supplier_with_nit(uuid, text, text, text, text, text, text, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.create_supplier_with_nit(uuid, text, text, text, text, text, text, text, boolean)
  to authenticated;

commit;

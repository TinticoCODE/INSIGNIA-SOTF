begin;

create table core.fx_rate (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default statement_timestamp(),
  currency_id uuid not null references core.currency(id),
  cop_per_unit numeric(24,10) not null check (cop_per_unit > 0),
  effective_at timestamptz not null,
  source text not null check (length(btrim(source)) between 3 and 240),
  operation_id uuid not null unique references core.operation(id)
);
create index fx_rate_history on core.fx_rate (currency_id, effective_at desc, id desc);
alter table core.fx_rate enable row level security;
revoke all on core.fx_rate from public, anon, authenticated, service_role;

create function core.reject_fx_rate_change()
returns trigger language plpgsql set search_path = ''
as $$
begin
  raise exception 'historical exchange rates are append-only' using errcode = '55000';
end;
$$;
create trigger fx_rate_append_only before update or delete or truncate on core.fx_rate
for each statement execute function core.reject_fx_rate_change();

insert into sec.permission (module, action, field_scope)
values ('purchasing', 'read_fx_rate', 'cost'), ('purchasing', 'record_fx_rate', 'cost');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and role.code in ('owner', 'accounting')
  and permission.module = 'purchasing' and permission.action in ('read_fx_rate', 'record_fx_rate')
  and permission.field_scope = 'cost';

create function public.fx_conversion_history(currency_code text default null, page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  rows jsonb;
  can_record boolean := crm.directory_actor('purchasing', 'record_fx_rate', 'cost') is not null;
begin
  if crm.directory_actor('purchasing', 'read_fx_rate', 'cost') is null then raise insufficient_privilege; end if;
  if page_offset is null or page_offset < 0 or (currency_code is not null and currency_code !~ '^[A-Z]{3}$') then
    raise invalid_parameter_value using message = 'Filtros de moneda inválidos.';
  end if;
  select coalesce(jsonb_agg(to_jsonb(entry) order by entry.effective_at desc, entry.id desc), '[]'::jsonb)
    into rows
  from (
    select rate.id, currency.code as currency, trim_scale(rate.cop_per_unit)::text as cop_per_unit,
      rate.effective_at, rate.source,
      operation.result->>'foreign_amount' as foreign_amount,
      operation.result->>'cop_amount' as cop_amount
    from core.fx_rate as rate
    join core.currency as currency on currency.id = rate.currency_id
    join core.operation as operation on operation.id = rate.operation_id
    where currency_code is null or currency.code = currency_code
    order by rate.effective_at desc, rate.id desc limit 26 offset page_offset
  ) as entry;
  return jsonb_build_object('conversions', case when jsonb_array_length(rows) > 25 then rows - 25 else rows end,
    'has_more', jsonb_array_length(rows) > 25, 'can_record', can_record);
end;
$$;

create function core.confirm_operation_audited(
  operation_id uuid, command_result jsonb, target_kind text, target_id uuid,
  before_redacted jsonb, after_redacted jsonb, reason text
) returns void language plpgsql security invoker set search_path = ''
as $$
declare
  completed core.operation%rowtype;
begin
  if reason is null or btrim(reason) = '' then raise invalid_parameter_value using message = 'La auditoría requiere un motivo.'; end if;
  update core.operation as op set status = 'confirmed', result = command_result
    where op.id = operation_id and op.status = 'pending' returning * into strict completed;
  insert into sec.audit_event (operation_id, actor_id, action, entity_kind, entity_id,
    before_redacted, after_redacted, reason, outcome, correlation_id)
  values (completed.id, completed.actor_id, completed.kind, target_kind, target_id,
    before_redacted, after_redacted, reason, 'confirmed', completed.correlation_id);
end;
$$;
revoke all on function core.confirm_operation_audited(uuid, jsonb, text, uuid, jsonb, jsonb, text)
  from public, anon, authenticated, service_role;

create function public.record_fx_conversion(
  operation_key uuid, currency_code text, foreign_amount_text text, cop_per_unit_text text,
  effective_at timestamptz, source text
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'record_fx_rate', 'cost');
  currency core.currency%rowtype;
  operation record;
  foreign_amount numeric;
  cop_per_unit numeric;
  fx_id uuid;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'No tienes permiso para registrar tasas.'; end if;
  currency_code := upper(btrim(currency_code));
  source := btrim(source);
  if operation_key is null or currency_code !~ '^[A-Z]{3}$'
    or foreign_amount_text is null or foreign_amount_text !~ '^(0|[1-9][0-9]{0,15})([.][0-9]{1,8})?$'
    or cop_per_unit_text is null or cop_per_unit_text !~ '^(0|[1-9][0-9]{0,13})([.][0-9]{1,10})?$'
    or effective_at is null or effective_at > statement_timestamp()
    or source is null or length(source) not between 3 and 240 then
    raise invalid_parameter_value using message = 'Revisa importe, tasa, fecha y fuente.';
  end if;
  foreign_amount := foreign_amount_text::numeric;
  cop_per_unit := cop_per_unit_text::numeric;
  if foreign_amount <= 0 or cop_per_unit <= 0 then
    raise invalid_parameter_value using message = 'El importe y la tasa deben ser mayores que cero.';
  end if;
  if currency_code = 'COP' and cop_per_unit <> 1 then
    raise invalid_parameter_value using message = 'La moneda base COP usa una tasa fija de 1.';
  end if;
  select * into currency from core.currency as item where item.code = currency_code and item.active for share;
  if not found then raise invalid_parameter_value using message = 'Moneda inexistente o inactiva.'; end if;

  select * into strict operation from core.claim_operation(actor, 'record_fx_conversion', operation_key::text,
    sha256(convert_to(jsonb_build_array(currency_code, foreign_amount, cop_per_unit, effective_at, source)::text, 'UTF8')),
    operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  insert into core.fx_rate (currency_id, cop_per_unit, effective_at, source, operation_id)
    values (currency.id, cop_per_unit, effective_at, source, operation.operation_id) returning id into fx_id;
  result := jsonb_build_object('id', fx_id, 'currency', currency.code,
    'foreign_amount', trim_scale(foreign_amount)::text,
    'cop_per_unit', trim_scale(cop_per_unit)::text,
    'cop_amount', trim_scale(foreign_amount * cop_per_unit)::text,
    'effective_at', effective_at, 'source', source);
  perform core.confirm_operation_audited(operation.operation_id, result, 'core.fx_rate', fx_id, null,
    jsonb_build_object('currency', currency.code, 'foreign_amount', trim_scale(foreign_amount)::text,
      'cop_per_unit', trim_scale(cop_per_unit)::text, 'cop_amount', result->>'cop_amount',
      'effective_at', effective_at, 'source', source), 'Registro declarado de conversión histórica.');
  return result;
end;
$$;

revoke all on function public.fx_conversion_history(text, integer),
  public.record_fx_conversion(uuid, text, text, text, timestamptz, text)
  from public, anon, authenticated, service_role;
grant execute on function public.fx_conversion_history(text, integer),
  public.record_fx_conversion(uuid, text, text, text, timestamptz, text) to authenticated;

commit;

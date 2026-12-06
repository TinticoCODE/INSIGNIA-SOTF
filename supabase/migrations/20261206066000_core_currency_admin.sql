begin;

alter table core.currency add column approval_reference text
  check (approval_reference is null or length(btrim(approval_reference)) between 3 and 240);

insert into sec.permission (module, action, field_scope)
values ('purchasing', 'configure_currency', 'cost');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and role.code = 'owner'
  and permission.module = 'purchasing' and permission.action = 'configure_currency'
  and permission.field_scope = 'cost';

create function public.fx_currency_list()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  currencies jsonb;
  can_configure boolean := crm.directory_actor('purchasing', 'configure_currency', 'cost') is not null;
begin
  if crm.directory_actor('purchasing', 'read_fx_rate', 'cost') is null then raise insufficient_privilege; end if;
  select coalesce(jsonb_agg(jsonb_build_object('code', currency.code, 'name', currency.name)
    order by currency.code), '[]'::jsonb) into currencies
  from core.currency as currency where currency.active;
  return jsonb_build_object('currencies', currencies, 'can_configure', can_configure);
end;
$$;

create function public.create_fx_currency(operation_key uuid, currency_code text, currency_name text,
  approval_reference text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'configure_currency', 'cost');
  operation record;
  created core.currency%rowtype;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'No tienes permiso para configurar monedas.'; end if;
  currency_code := upper(btrim(currency_code));
  currency_name := btrim(currency_name);
  approval_reference := btrim(approval_reference);
  if operation_key is null or currency_code is null or currency_code !~ '^[A-Z]{3}$'
    or currency_code in ('COP', 'USD', 'CNY')
    or currency_name is null or length(currency_name) not between 2 and 80
    or approval_reference is null or length(approval_reference) not between 3 and 240 then
    raise invalid_parameter_value using message = 'Código, nombre y referencia de aprobación son obligatorios.';
  end if;
  select * into strict operation from core.claim_operation(actor, 'create_fx_currency', operation_key::text,
    sha256(convert_to(jsonb_build_array(currency_code, currency_name, approval_reference)::text, 'UTF8')),
    operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  insert into core.currency (code, name, approval_reference)
  values (currency_code, currency_name, approval_reference) returning * into created;
  result := jsonb_build_object('code', created.code, 'name', created.name, 'active', created.active);
  perform core.confirm_operation_audited(operation.operation_id, result, 'core.currency', created.id, null,
    jsonb_build_object('code', created.code, 'name', created.name,
      'approval_reference', created.approval_reference), 'Alta de moneda con referencia de aprobación.');
  return result;
end;
$$;

revoke all on function public.fx_currency_list(),
  public.create_fx_currency(uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.fx_currency_list(),
  public.create_fx_currency(uuid, text, text, text) to authenticated;

commit;

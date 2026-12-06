begin;

alter table buy.purchase_order add column incoterm_version text
  check (incoterm_version is null or length(btrim(incoterm_version)) between 1 and 20);
alter table buy.purchase_order add column named_place text
  check (named_place is null or length(btrim(named_place)) between 1 and 160);

insert into sec.permission (module, action, field_scope)
values ('purchasing', 'edit_draft_terms', 'order');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and role.code = 'owner'
  and permission.module = 'purchasing' and permission.action = 'edit_draft_terms'
  and permission.field_scope = 'order';

create or replace function public.purchase_draft_list(page_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  rows jsonb;
  rates jsonb := '[]'::jsonb;
  can_price boolean := crm.directory_actor('purchasing', 'read_drafts', 'cost') is not null;
begin
  if crm.directory_actor('purchasing', 'read_drafts', 'order') is null then raise insufficient_privilege; end if;
  if page_offset is null or page_offset < 0 then raise invalid_parameter_value; end if;
  if can_price then
    select coalesce(jsonb_agg(to_jsonb(entry) order by entry.effective_at desc, entry.id desc), '[]'::jsonb)
      into rates
    from (
      select rate.id, currency.code as currency, trim_scale(rate.cop_per_unit)::text as cop_per_unit,
        rate.effective_at, rate.source
      from core.fx_rate as rate join core.currency as currency on currency.id = rate.currency_id
      order by rate.effective_at desc, rate.id desc limit 100
    ) as entry;
  end if;
  select coalesce(jsonb_agg(to_jsonb(entry) order by entry.created_at desc, entry.id desc), '[]'::jsonb) into rows
  from (
    select purchase.id, purchase.number, purchase.created_at, purchase.version, purchase.commercial_state,
      purchase.fx_rate_id, purchase.incoterm, purchase.incoterm_version, purchase.named_place, purchase.expected_at,
      party.display_name as supplier, currency.code as currency,
      case when can_price and purchase.commercial_state = 'draft' then (
        select trim_scale(sum(line.ordered_qty * line.unit_price))::text
        from buy.purchase_line as line where line.order_id = purchase.id
      ) end as estimate,
      case when can_price and purchase.commercial_state = 'draft'
        and (currency.code = 'COP' or rate.id is not null) then (
          select trim_scale(sum(line.ordered_qty * line.unit_price * coalesce(rate.cop_per_unit, 1)))::text
          from buy.purchase_line as line where line.order_id = purchase.id
        ) end as cop_estimate,
      trim_scale(rate.cop_per_unit)::text as cop_per_unit,
      (select jsonb_agg(jsonb_build_object('sku', sku.code, 'quantity', trunc(line.ordered_qty)::text) order by sku.code)
       from buy.purchase_line as line join inv.sku as sku on sku.id = line.sku_id where line.order_id = purchase.id) as lines
    from buy.purchase_order as purchase
    join buy.supplier as supplier on supplier.id = purchase.supplier_id
    join crm.party as party on party.id = supplier.party_id
    join core.currency as currency on currency.id = purchase.currency_id
    left join core.fx_rate as rate on rate.id = purchase.fx_rate_id
    where purchase.commercial_state in ('draft', 'cancelled')
    order by purchase.created_at desc, purchase.id desc limit 26 offset page_offset
  ) as entry;
  return jsonb_build_object('drafts', case when jsonb_array_length(rows) > 25 then rows - 25 else rows end,
    'has_more', jsonb_array_length(rows) > 25,
    'can_create', crm.directory_actor('purchasing', 'create_draft', 'cost') is not null,
    'can_cancel', crm.directory_actor('purchasing', 'cancel_draft', 'order') is not null,
    'can_set_rate', crm.directory_actor('purchasing', 'apply_draft_fx', 'cost') is not null,
    'can_edit_terms', crm.directory_actor('purchasing', 'edit_draft_terms', 'order') is not null,
    'fx_rates', rates);
end;
$$;

create function public.update_purchase_draft_terms(
  operation_key uuid, purchase_id uuid, expected_version integer, incoterm_code text,
  incoterm_version text, named_place text, expected_at timestamptz
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'edit_draft_terms', 'order');
  operation record;
  target buy.purchase_order%rowtype;
  previous_terms jsonb;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'No tienes permiso para editar los datos de entrega.'; end if;
  incoterm_code := nullif(upper(btrim(incoterm_code)), '');
  incoterm_version := nullif(btrim(incoterm_version), '');
  named_place := nullif(btrim(named_place), '');
  if operation_key is null or purchase_id is null or expected_version is null or expected_version < 1
    or (incoterm_code is not null and incoterm_code not in ('EXW', 'FOB', 'DAP', 'DDP'))
    or (incoterm_code is null and (incoterm_version is not null or named_place is not null))
    or (incoterm_code is not null and incoterm_version is null)
    or (incoterm_version is not null and length(incoterm_version) > 20)
    or (named_place is not null and length(named_place) > 160) then
    raise invalid_parameter_value using message = 'Revisa el Incoterm, la versión y el lugar nombrado.';
  end if;

  select * into strict operation from core.claim_operation(actor, 'update_purchase_draft_terms', operation_key::text,
    sha256(convert_to(jsonb_build_array(purchase_id, expected_version, incoterm_code, incoterm_version, named_place, expected_at)::text, 'UTF8')),
    operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  select * into strict target from buy.purchase_order as purchase where purchase.id = purchase_id for update;
  if target.commercial_state <> 'draft' or target.version <> expected_version
    or target.financial_state <> 'uncommitted' or target.logistic_state <> 'not_received' then
    raise serialization_failure using message = 'El borrador cambió. Actualiza la lista e inténtalo de nuevo.';
  end if;
  previous_terms := jsonb_build_object('incoterm', target.incoterm, 'incoterm_version', target.incoterm_version,
    'named_place', target.named_place, 'expected_at', target.expected_at);
  update buy.purchase_order set incoterm = incoterm_code, incoterm_version = update_purchase_draft_terms.incoterm_version,
    named_place = update_purchase_draft_terms.named_place, expected_at = update_purchase_draft_terms.expected_at,
    version = version + 1 where id = target.id returning * into target;
  result := jsonb_build_object('id', target.id, 'number', target.number, 'version', target.version,
    'incoterm', target.incoterm, 'incoterm_version', target.incoterm_version,
    'named_place', target.named_place, 'expected_at', target.expected_at,
    'incomplete', target.incoterm = 'DAP' and target.named_place is null);
  perform core.confirm_operation_audited(operation.operation_id, result, 'buy.purchase_order', target.id,
    previous_terms,
    jsonb_build_object('incoterm', target.incoterm, 'incoterm_version', target.incoterm_version,
      'named_place', target.named_place, 'expected_at', target.expected_at),
    'Edición de datos declarados de entrega; no atribuye obligaciones ni confirma la compra.');
  return result;
end;
$$;

create or replace function public.cancel_purchase_draft(operation_key uuid, purchase_id uuid, expected_version integer)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'cancel_draft', 'order');
  operation record;
  target buy.purchase_order%rowtype;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'No tienes permiso para cancelar borradores.'; end if;
  if operation_key is null or purchase_id is null or expected_version is null or expected_version < 1 then
    raise invalid_parameter_value using message = 'Solicitud de cancelación inválida.';
  end if;
  select * into strict operation from core.claim_operation(actor, 'cancel_purchase_draft', operation_key::text,
    sha256(convert_to(jsonb_build_array(purchase_id, expected_version)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;
  select * into strict target from buy.purchase_order as purchase where purchase.id = purchase_id for update;
  if target.commercial_state <> 'draft' or target.version <> expected_version
    or target.financial_state <> 'uncommitted' or target.logistic_state <> 'not_received' then
    raise serialization_failure using message = 'El borrador cambió. Actualiza la lista e inténtalo de nuevo.';
  end if;
  update buy.purchase_order set commercial_state = 'cancelled', version = version + 1
    where id = target.id returning * into target;
  result := jsonb_build_object('id', target.id, 'number', target.number,
    'commercial_state', target.commercial_state, 'version', target.version);
  perform core.confirm_operation_audited(operation.operation_id, result, 'buy.purchase_order', target.id,
    jsonb_build_object('number', target.number, 'commercial_state', 'draft', 'version', expected_version),
    jsonb_build_object('number', target.number, 'commercial_state', 'cancelled', 'version', target.version),
    'Cancelación de borrador sin compromiso financiero ni recepción.');
  return result;
end;
$$;

revoke all on function public.purchase_draft_list(integer),
  public.update_purchase_draft_terms(uuid, uuid, integer, text, text, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.purchase_draft_list(integer),
  public.update_purchase_draft_terms(uuid, uuid, integer, text, text, text, timestamptz) to authenticated;

commit;

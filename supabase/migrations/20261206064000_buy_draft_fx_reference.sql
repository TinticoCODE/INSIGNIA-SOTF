begin;

alter table buy.purchase_order add column fx_rate_id uuid references core.fx_rate(id);

insert into sec.permission (module, action, field_scope)
values ('purchasing', 'apply_draft_fx', 'cost');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and role.code = 'owner'
  and permission.module = 'purchasing' and permission.action = 'apply_draft_fx'
  and permission.field_scope = 'cost';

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
      purchase.fx_rate_id, party.display_name as supplier, currency.code as currency,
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
    'fx_rates', rates);
end;
$$;

create function public.set_purchase_draft_fx(
  operation_key uuid, purchase_id uuid, expected_version integer, selected_fx_rate_id uuid
) returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := crm.directory_actor('purchasing', 'apply_draft_fx', 'cost');
  operation record;
  target buy.purchase_order%rowtype;
  selected_rate core.fx_rate%rowtype;
  previous_fx_rate_id uuid;
  currency_code text;
  result jsonb;
begin
  if actor is null then raise insufficient_privilege using message = 'No tienes permiso para asociar tasas a borradores.'; end if;
  if operation_key is null or purchase_id is null or expected_version is null or expected_version < 1 then
    raise invalid_parameter_value using message = 'Solicitud de conversión del borrador inválida.';
  end if;
  select * into strict operation from core.claim_operation(actor, 'set_purchase_draft_fx', operation_key::text,
    sha256(convert_to(jsonb_build_array(purchase_id, expected_version, selected_fx_rate_id)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;

  select * into strict target from buy.purchase_order as purchase where purchase.id = purchase_id for update;
  previous_fx_rate_id := target.fx_rate_id;
  select code into strict currency_code from core.currency where id = target.currency_id;
  if target.commercial_state <> 'draft' or target.version <> expected_version
    or target.financial_state <> 'uncommitted' or target.logistic_state <> 'not_received' then
    raise serialization_failure using message = 'El borrador cambió. Actualiza la lista e inténtalo de nuevo.';
  end if;
  if selected_fx_rate_id is null then
    if currency_code <> 'COP' then raise invalid_parameter_value using message = 'Selecciona una tasa histórica para la moneda extranjera.'; end if;
  else
    select * into strict selected_rate from core.fx_rate as rate
      where rate.id = selected_fx_rate_id for share;
    if selected_rate.currency_id <> target.currency_id or selected_rate.effective_at > statement_timestamp() then
      raise invalid_parameter_value using message = 'La tasa seleccionada no corresponde a la moneda del borrador.';
    end if;
  end if;

  update buy.purchase_order set fx_rate_id = selected_fx_rate_id, version = version + 1
    where id = target.id returning * into target;
  result := jsonb_build_object('id', target.id, 'number', target.number, 'fx_rate_id', target.fx_rate_id,
    'version', target.version);
  perform core.confirm_operation_audited(operation.operation_id, result, 'buy.purchase_order', target.id,
    jsonb_build_object('number', target.number, 'fx_rate_id', previous_fx_rate_id, 'version', expected_version),
    jsonb_build_object('number', target.number, 'fx_rate_id', target.fx_rate_id, 'version', target.version,
      'cop_per_unit', case when selected_fx_rate_id is null then '1' else trim_scale(selected_rate.cop_per_unit)::text end),
    'Asociación de tasa histórica para consulta del estimado en COP; sin contabilización.');
  return result;
end;
$$;

revoke all on function public.purchase_draft_list(integer),
  public.set_purchase_draft_fx(uuid, uuid, integer, uuid) from public, anon, authenticated, service_role;
grant execute on function public.purchase_draft_list(integer),
  public.set_purchase_draft_fx(uuid, uuid, integer, uuid) to authenticated;

commit;

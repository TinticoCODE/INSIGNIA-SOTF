begin;

alter table buy.purchase_order drop constraint purchase_order_commercial_state_check;
alter table buy.purchase_order add constraint purchase_order_commercial_state_check
  check (commercial_state in ('draft', 'cancelled'));
alter table buy.purchase_order drop constraint purchase_order_check;
alter table buy.purchase_order add constraint purchase_order_policy_required
  check (commercial_state in ('draft', 'cancelled') or policy_id is not null);

insert into sec.permission (module, action, field_scope)
values ('purchasing', 'cancel_draft', 'order');
insert into sec.role_permission (role_id, permission_id, effect)
select role.id, permission.id, 'allow'
from sec.role as role cross join sec.permission as permission
where role.is_builtin and role.code = 'owner'
  and permission.module = 'purchasing' and permission.action = 'cancel_draft'
  and permission.field_scope = 'order';

create or replace function public.purchase_draft_list(page_offset integer default 0)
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
    select purchase.id, purchase.number, purchase.created_at, purchase.commercial_state,
      party.display_name as supplier, currency.code as currency,
      case when can_price and purchase.commercial_state = 'draft' then (
        select trim_scale(sum(line.ordered_qty * line.unit_price))::text
        from buy.purchase_line as line where line.order_id = purchase.id
      ) end as estimate,
      (select jsonb_agg(jsonb_build_object('sku', sku.code, 'quantity', trunc(line.ordered_qty)::text) order by sku.code)
       from buy.purchase_line as line join inv.sku as sku on sku.id = line.sku_id where line.order_id = purchase.id) as lines
    from buy.purchase_order as purchase
    join buy.supplier as supplier on supplier.id = purchase.supplier_id
    join crm.party as party on party.id = supplier.party_id
    join core.currency as currency on currency.id = purchase.currency_id
    where purchase.commercial_state in ('draft', 'cancelled')
    order by purchase.created_at desc, purchase.id desc limit 26 offset page_offset
  ) as entry;
  return jsonb_build_object('drafts', case when jsonb_array_length(rows) > 25 then rows - 25 else rows end,
    'has_more', jsonb_array_length(rows) > 25,
    'can_create', crm.directory_actor('purchasing', 'create_draft', 'cost') is not null,
    'can_cancel', crm.directory_actor('purchasing', 'cancel_draft', 'order') is not null);
end;
$$;

create function public.cancel_purchase_draft(operation_key uuid, purchase_id uuid, expected_version integer)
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

  select * into strict target from buy.purchase_order as purchase
    where purchase.id = purchase_id for update;
  select * into strict operation from core.claim_operation(actor, 'cancel_purchase_draft', operation_key::text,
    sha256(convert_to(jsonb_build_array(purchase_id, expected_version)::text, 'UTF8')), operation_key);
  if operation.disposition = 'confirmed' then return operation.operation_result; end if;
  if operation.disposition <> 'new' then raise unique_violation using message = 'Conflicto de operación.'; end if;
  if target.commercial_state <> 'draft' or target.version <> expected_version
    or target.financial_state <> 'uncommitted' or target.logistic_state <> 'not_received' then
    raise serialization_failure using message = 'El borrador cambió. Actualiza la lista e inténtalo de nuevo.';
  end if;

  update buy.purchase_order set commercial_state = 'cancelled', version = version + 1
    where id = target.id returning * into target;
  insert into sec.audit_event (operation_id, actor_id, action, entity_kind, entity_id,
    before_redacted, after_redacted, reason, outcome, correlation_id)
  values (operation.operation_id, actor, 'cancel_purchase_draft', 'buy.purchase_order', target.id,
    jsonb_build_object('number', target.number, 'commercial_state', 'draft', 'version', expected_version),
    jsonb_build_object('number', target.number, 'commercial_state', 'cancelled', 'version', target.version),
    'Cancelación de borrador sin compromiso financiero ni recepción.', 'confirmed', operation_key);
  result := jsonb_build_object('id', target.id, 'number', target.number,
    'commercial_state', target.commercial_state, 'version', target.version);
  perform core.confirm_operation(operation.operation_id, result, 'buy.purchase_order', target.id);
  return result;
end;
$$;

revoke all on function public.purchase_draft_list(integer),
  public.cancel_purchase_draft(uuid, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.purchase_draft_list(integer),
  public.cancel_purchase_draft(uuid, uuid, integer) to authenticated;

commit;

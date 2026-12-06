begin;

create function public.supplier_currency_list()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  currencies jsonb;
begin
  if crm.directory_actor('purchasing', 'read_directory', 'directory') is null then raise insufficient_privilege; end if;
  select coalesce(jsonb_agg(jsonb_build_object('code', currency.code, 'name', currency.name)
    order by currency.code), '[]'::jsonb) into currencies
  from core.currency as currency where currency.active;
  return jsonb_build_object('currencies', currencies);
end;
$$;

revoke all on function public.supplier_currency_list() from public, anon, authenticated, service_role;
grant execute on function public.supplier_currency_list() to authenticated;

commit;

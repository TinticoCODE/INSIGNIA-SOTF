#!/usr/bin/env bash
set -euo pipefail

repo_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
preflight_dir="$HOME/Proyectos/insignia-supabase-preflight"
project=insignia-supabase-preflight
container="supabase_db_$project"
cli="$preflight_dir/node_modules/.bin/supabase"

cd "$preflight_dir"
test -x "$cli"
test -f supabase/config.jsonc
test ! -f supabase/.temp/project-ref

published=$(docker ps --filter "label=com.supabase.cli.project=$project" --format '{{.Ports}}')
loopback_ports=$(printf '%s\n' "$published" | tr ',' '\n' | awk '{
  gsub(/^[ \t]+|[ \t]+$/, "")
  if ($0 ~ /->/ && $0 !~ /^127\.0\.0\.1:[0-9]+->/) exit 1
  if ($0 ~ /^127\.0\.0\.1:[0-9]+->/) {
    split($0, binding, /:|->/)
    print binding[2]
  }
}') || { echo 'Preflight detenido: hay puertos publicados fuera de 127.0.0.1.' >&2; exit 1; }
for port in 54321 54322; do
  if ! printf '%s\n' "$loopback_ports" | grep -Fxq "$port"; then
    echo "Preflight detenido: falta el puerto local $port." >&2
    exit 1
  fi
done
db_binding=$(docker port "$container" 5432/tcp)
if [[ "$db_binding" != '127.0.0.1:54322' ]]; then
  echo 'Preflight detenido: el puerto de PostgreSQL no coincide con el destino aislado.' >&2
  exit 1
fi

shopt -s nullglob
migrations=("$repo_dir"/supabase/migrations/*.sql)
(("${#migrations[@]}" > 0))
for staged in supabase/migrations/*.sql; do
  if ! cmp -s "$staged" "$repo_dir/supabase/migrations/${staged##*/}"; then
    echo "Preflight detenido: la migración ${staged##*/} difiere o es ajena al ERP." >&2
    exit 1
  fi
done

mkdir -p supabase/migrations
for migration in "${migrations[@]}"; do
  target="supabase/migrations/${migration##*/}"
  if [[ ! -e "$target" ]]; then
    cp "$migration" "$target"
  fi
done

# CLI 3.5.0 targets local development by default unless --remote is supplied.
env -u SUPABASE_STACK CI=1 "$cli" migration up --workdir "$preflight_dir"
docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'
do $$
begin
  if to_regprocedure('public.start_erp_session()') is null
      or to_regprocedure('public.erp_session_status()') is null then
    raise exception 'falta la conexión con Supabase Auth';
  end if;
  if not has_function_privilege('authenticated', 'public.start_erp_session()', 'execute')
      or has_function_privilege('anon', 'public.start_erp_session()', 'execute')
      or not has_function_privilege('authenticated', 'public.erp_session_status()', 'execute')
      or has_function_privilege('anon', 'public.erp_session_status()', 'execute') then
    raise exception 'permisos inesperados para start_erp_session';
  end if;
  if to_regprocedure('public.inventory_catalog(text,integer)') is null
      or to_regprocedure('public.set_inventory_sku_suppliers(uuid,uuid,jsonb,integer)') is null
      or to_regprocedure('public.inventory_stock(uuid,integer)') is null
      or to_regprocedure('public.consume_inventory_supply(uuid,uuid,uuid,text)') is null
      or to_regprocedure('public.record_inventory_stock(uuid,text,uuid,text,uuid,text,text)') is null then
    raise exception 'falta un RPC de inventario';
  end if;
  if has_function_privilege('anon', 'public.inventory_stock(uuid,integer)', 'execute')
      or has_function_privilege('anon', 'public.set_inventory_sku_suppliers(uuid,uuid,jsonb,integer)', 'execute')
      or has_function_privilege('anon', 'public.consume_inventory_supply(uuid,uuid,uuid,text)', 'execute')
      or has_function_privilege('anon', 'public.record_inventory_stock(uuid,text,uuid,text,uuid,text,text)', 'execute') then
    raise exception 'permisos inesperados para inventario';
  end if;
  if not has_function_privilege('authenticated', 'public.consume_inventory_supply(uuid,uuid,uuid,text)', 'execute') then
    raise exception 'falta el permiso de ejecución autenticada para consumo de insumos';
  end if;
  if not has_function_privilege('authenticated', 'public.set_inventory_sku_suppliers(uuid,uuid,jsonb,integer)', 'execute')
      or has_table_privilege('authenticated', 'inv.sku_supplier', 'select')
      or has_table_privilege('authenticated', 'inv.sku_supplier', 'insert')
      or has_table_privilege('anon', 'inv.sku_supplier', 'select') then
    raise exception 'permisos inesperados para la asociación de proveedores';
  end if;
  if to_regprocedure('public.inventory_minimums()') is null
      or to_regprocedure('public.set_inventory_minimum(uuid,uuid,integer,integer)') is null
      or has_function_privilege('anon', 'public.set_inventory_minimum(uuid,uuid,integer,integer)', 'execute') then
    raise exception 'faltan mínimos de inventario o sus permisos no coinciden';
  end if;
  if to_regprocedure('public.party_directory(text,text,integer)') is null
      or to_regprocedure('public.operational_overview()') is null then
    raise exception 'falta el directorio o resumen operativo';
  end if;
  if to_regprocedure('public.supplier_category_list()') is null
      or to_regprocedure('public.create_supplier_category(uuid,text)') is null
      or to_regprocedure('public.set_supplier_categories(uuid,uuid,uuid[],integer)') is null
      or to_regprocedure('public.supplier_currency_list()') is null
      or has_function_privilege('anon', 'public.create_supplier_category(uuid,text)', 'execute')
      or has_function_privilege('anon', 'public.set_supplier_categories(uuid,uuid,uuid[],integer)', 'execute')
      or has_function_privilege('anon', 'public.supplier_currency_list()', 'execute') then
    raise exception 'faltan las categorías de proveedor o sus permisos no coinciden';
  end if;
  if has_function_privilege('anon', 'public.party_directory(text,text,integer)', 'execute')
      or has_function_privilege('anon', 'public.operational_overview()', 'execute') then
    raise exception 'permisos inesperados para directorio o resumen';
  end if;
  if to_regprocedure('public.purchase_offer_catalog(text,text,integer)') is null
      or has_function_privilege('anon', 'public.purchase_offer_catalog(text,text,integer)', 'execute') then
    raise exception 'falta el catálogo de ofertas o sus permisos no coinciden';
  end if;
  if to_regprocedure('public.purchase_draft_list(integer)') is null
      or to_regprocedure('public.create_purchase_draft(uuid,jsonb)') is null
      or has_function_privilege('anon', 'public.create_purchase_draft(uuid,jsonb)', 'execute') then
    raise exception 'faltan los borradores o sus permisos no coinciden';
  end if;
  if to_regprocedure('public.cancel_purchase_draft(uuid,uuid,integer)') is null
      or has_function_privilege('anon', 'public.cancel_purchase_draft(uuid,uuid,integer)', 'execute') then
    raise exception 'falta cancelar borrador o sus permisos no coinciden';
  end if;
  if to_regprocedure('public.fx_conversion_history(text,integer)') is null
      or to_regprocedure('public.record_fx_conversion(uuid,text,text,text,timestamptz,text)') is null
      or has_function_privilege('anon', 'public.record_fx_conversion(uuid,text,text,text,timestamptz,text)', 'execute') then
    raise exception 'falta el registro de tasas históricas o sus permisos no coinciden';
  end if;
  if to_regprocedure('public.fx_currency_list()') is null
      or to_regprocedure('public.create_fx_currency(uuid,text,text,text)') is null
      or has_function_privilege('anon', 'public.create_fx_currency(uuid,text,text,text)', 'execute') then
    raise exception 'falta configurar monedas o sus permisos no coinciden';
  end if;
  if to_regprocedure('public.set_purchase_draft_fx(uuid,uuid,integer,uuid)') is null
      or has_function_privilege('anon', 'public.set_purchase_draft_fx(uuid,uuid,integer,uuid)', 'execute') then
    raise exception 'falta asociar la tasa al borrador o sus permisos no coinciden';
  end if;
  if to_regprocedure('public.update_purchase_draft_terms(uuid,uuid,integer,text,text,text,timestamptz)') is null
      or has_function_privilege('anon', 'public.update_purchase_draft_terms(uuid,uuid,integer,text,text,text,timestamptz)', 'execute') then
    raise exception 'faltan los datos de entrega del borrador o sus permisos no coinciden';
  end if;
end;
$$;
insert into sec.local_password_account (user_id)
select account.id from sec.app_user as account
where account.email_normalized ~ '^insignia-prueba-[a-z0-9-]+@example[.]com$'
  and exists (select 1 from sec.user_role as membership join sec.role as role on role.id = membership.role_id
    where membership.user_id = account.id and role.code in ('sales', 'inventory', 'accounting') and role.is_builtin)
on conflict (user_id) do nothing;

select current_setting('server_version') as postgres_version,
       to_regprocedure('public.start_erp_session()') as auth_rpc,
       to_regprocedure('public.erp_session_status()') as status_rpc,
       to_regprocedure('public.inventory_stock(uuid,integer)') as stock_rpc,
       to_regprocedure('public.consume_inventory_supply(uuid,uuid,uuid,text)') as supply_rpc,
       to_regprocedure('public.inventory_minimums()') as minimums_rpc,
       (select count(*) from supabase_migrations.schema_migrations) as recorded_migrations;
SQL

# P03 · Detección de NIT duplicado en proveedores

**Ticket:** T6-32 · **Requisito:** RF-218 · **Criterio:** CA-COM-039 · **Vista:** UI-COM-01.

## Alcance implementado

- El alta de proveedores en Colombia admite NIT opcional y lo normaliza a dígitos para cotejo.
- La base de datos aplica la autorización de sesión ERP AAL2 y permiso de creación de proveedor.
- Los identificadores quedan en `crm.party_identifier`, con RLS y sin permisos directos para los roles de API.
- Una coincidencia responde con un código dedicado. La interfaz muestra la advertencia y requiere confirmación explícita para guardar otra ficha.
- La confirmación conserva dos proveedores distintos. No fusiona datos ni devuelve el NIT en directorios o resultados de operación.
- No se consulta DIAN; el NIT se trata como dato ingresado, no como identidad verificada.

## Verificación ejecutada

- `npm run test:db`: correcto; 88 pruebas totales, incluyendo 47 de puente de Auth y directorios. Las nuevas comprobaciones cubren coincidencia con formatos equivalentes, rechazo previo a la revisión, alta separada tras confirmación, reintento idempotente, proyección sin NIT y denegación de acceso directo/sin permiso.
- `npm run typecheck`: correcto.
- `npm run build -- --outDir /tmp/insignia-erp-build`: correcto.
- `npm run verify:trace`: correcto; 390 requisitos, 256 RF candidatos y 96 fronteras.
- `npm run verify:licenses`: correcto; SBOM y lockfile coinciden.
- `git diff --check`: correcto.

## Aplicación en Supabase local

El usuario ejecutó `bash ops/scripts/verify-supabase-preflight.sh` en el stack local. La salida reportó la aplicación de `20261206071000_inv_supply_consumption.sql` y `20261206072000_buy_supplier_nit_duplicates.sql`, base al día y PostgreSQL 17.12 con 26 migraciones registradas. Esta evidencia proviene de la terminal del usuario; no se leyó ni modificó una instancia remota.

## Límites y estado

La prueba de base usa PGlite e interfaces simuladas para Auth; no demuestra una instalación de Supabase real ni la validación del NIT por DIAN. La migración aún debe aplicarse al stack Supabase local del usuario con `bash ops/scripts/verify-supabase-preflight.sh`.

El comportamiento solicitado por CA-COM-039 está implementado y probado localmente. No se declara cerrado el CP-RF-218: el cotejo literal del bloque reconstruido sigue pendiente según el maestro aprobado.

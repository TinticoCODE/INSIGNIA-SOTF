# Insignia ERP

Base local P00 y cortes iniciales de P01. El [maestro aprobado](docs/master.md) y su [índice](docs/index.md) contienen la especificación. El [informe de P00](docs/evidence/P00.md) registra el alcance y las comprobaciones.

Con Node.js 22.23.5 y npm 10.9.9, ejecutar desde la raíz:

```sh
npm ci --ignore-scripts
npm run ci:local
```

`ci:local` verifica hashes, requisitos, dependencias y el inventario npm, y ejecuta las pruebas de sesión, operaciones, auditoría y permisos en PostgreSQL embebido. Consulta el [alcance de P01](docs/evidence/P01-sesion.md). Los scripts de lint, tipos, build, integración, E2E y accesibilidad se incorporarán con sus componentes.

Los artefactos de trazabilidad se regeneran con `node ops/scripts/trace.mjs --generate`. El maestro debe coincidir con la copia aprobada. Para revisar la configuración futura, usar los valores ilustrativos de `.env.example`.

## Abrir la demostración sin iniciar sesión

```sh
npm run dev:web
```

Abre `http://127.0.0.1:5173`. Este modo funciona con datos de demostración en memoria, sin Docker, claves ni cuentas. Los cambios se descartan al recargar.

## Abrir la web conectada a Supabase en el preflight local

Con Supabase en ejecución en la red local validada, desde la terminal que accede a Docker:

```sh
bash ops/scripts/start-web-preflight.sh --crear-cuenta
```

El comando verifica el destino, aplica las migraciones pendientes, prepara una cuenta sintética opcional y abre el servidor en `http://127.0.0.1:5173`. Las cuentas sintéticas del preflight con rol Inventario, Ventas o Contabilidad entran con correo y contraseña. Administrador y Propietario usan TOTP. Para usar una cuenta que ya existe, omitir `--crear-cuenta`. El comando genera un correo sintético y una clave temporal, y los muestra una vez en la terminal interactiva. El navegador solo recibe la clave publicable y mantiene la sesión en memoria. Esta configuración usa el proxy local de Vite.

En **Inventario → Productos y categorías** puedes buscar fichas y crear categorías, productos y variantes si tu rol tiene permiso. Las cuentas sintéticas nuevas reciben el rol Inventario en el preflight. Los cambios se registran en PostgreSQL y crear una ficha no genera existencias.

Desde cada SKU puedes abrir **Lotes y kardex**. El rol Inventario consulta saldos y registra salidas sobre lotes disponibles. La apertura manual exige el permiso de propietario por incluir el costo inicial. Las compras, reservas y ajustes tendrán sus propios comandos.

Para probar los directorios **Clientes** y **Proveedores** en el preflight, puedes crear una cuenta sintética con permisos de administración:

```sh
bash ops/scripts/start-web-preflight.sh --crear-cuenta administrator
```

La cuenta de prueba conserva las restricciones del rol Administrador, incluido el acceso financiero deshabilitado por defecto. **Inicio** muestra los indicadores operativos permitidos por el rol.

La demo también se puede generar como un archivo HTML que abre sin servidor:

```sh
npm run build:demo
```

En **Compras**, consulta una cantidad, añade ofertas vigentes y guarda el borrador. El borrador conserva precios y cantidades y no confirma la compra.

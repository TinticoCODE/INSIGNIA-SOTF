# Insignia ERP

Base local P00 y cortes iniciales de P01. El [maestro aprobado](docs/master.md) y su [índice](docs/index.md) contienen la especificación. El [informe de P00](docs/evidence/P00.md) registra el alcance y las comprobaciones.

Con Node.js 22.23.5 y npm 10.9.9, ejecutar desde la raíz:

```sh
npm ci --ignore-scripts
npm run ci:local
```

`ci:local` verifica hashes, requisitos, dependencias y el inventario npm, y ejecuta las pruebas de sesión, operaciones, auditoría y permisos en PostgreSQL embebido. Consulta el [alcance de P01](docs/evidence/P01-sesion.md). Los scripts de lint, tipos, build, integración, E2E y accesibilidad se incorporarán con sus componentes.

Los artefactos de trazabilidad se regeneran con `node ops/scripts/trace.mjs --generate`. El maestro debe coincidir con la copia aprobada. Para revisar la configuración futura, usar los valores ilustrativos de `.env.example`.

# P00 · ejecución de preparación autorizada

Se tomó un archivo Git del commit `0bced8f` y se extrajo en `/tmp/insignia-p00.TvR8a2`. El árbol de trabajo original conserva los cambios de P01 que estaban pendientes. Este corte se limita a preparar infraestructura y evidencia P00.

| Comprobación | Resultado |
| --- | --- |
| `git diff --check` | Sin errores en los cambios rastreados existentes |
| `npm ci --offline --ignore-scripts --no-audit --no-fund` | Reprodujo el lockfile desde caché, con una dependencia de desarrollo |
| `npm run verify:trace` | 390 requisitos, 256 RF de A, 96 fronteras y 16 aristas D sin ciclos ni salida de A. Maestro y E5 por hash verificados |
| `npm run verify:licenses` | Coincidencia entre manifiesto, lockfile y SBOM |
| `npm sbom --package-lock-only --sbom-format cyclonedx` | SBOM nuevo en la copia temporal. PGlite 0.4.3, Apache-2.0 según metadatos npm |
| PostgreSQL embebido | Arrancó una BD nueva en memoria con motor 17.5, usuario y BD `postgres` y `search_path` `public`. Cero esquemas `core` o `sec`. Se cerró al terminar |
| Docker Engine | El cliente existente devolvió permiso denegado al consultar el daemon |
| Supabase CLI 3.5.0 | Consulta de registro: EAI_AGAIN. Consulta offline: ENOTCACHED. CLI ausente en PATH |
| Puertos | `ss` recibió permiso denegado. La escucha en loopback recibió EPERM en 5173, 54321, 54322, 54323 y 54324. Ocupación en el host sin verificar |

La prueba embebida sirve como evidencia local de compatibilidad limitada. El arranque de la pila Supabase, las versiones efectivas de PostgreSQL/Auth/Edge/Storage, las escuchas locales y el snapshot M00 del entorno objetivo siguen bloqueados. El runtime nativo experimental requiere CLI y distribución de servicios accesibles. En este corte no se instaló el CLI, no se aplicaron migraciones del ERP ni se vinculó infraestructura remota.

G-01 conserva evidencia estructural preliminar y los pendientes de cotejo primario y fronteras. G-08 conserva SBOM inicial y presupuesto tecnológico comprometido de $0 COP. Quedan pendientes la admisión de versiones finales, la elegibilidad y términos aplicables, y las pruebas de capacidad, portabilidad y recuperación. EXP-01 permanece parcial.

Para completar el preflight se necesita una sesión autorizada capaz de acceder a la distribución oficial de Supabase y abrir escuchas de loopback. Usar un runtime compatible con acceso concedido o validar el runtime nativo según la versión aprobada. Repetir la comprobación en un directorio desechable vacío antes de incorporar migraciones del ERP.

## Reanudación con Supabase CLI 3.5.0

El usuario instaló el CLI fijado a 3.5.0 en `~/Proyectos/insignia-supabase-preflight`. Se comprobó la versión desde esta sesión y se ejecutó `supabase init` con éxito en ese directorio, que estaba libre de migraciones. El formato generado es `supabase/config.jsonc`. `supabase start` devolvió `DockerLifecycleInspectError` por permiso denegado al consultar el socket de Docker. Por tanto, el CLI y la inicialización local están verificados. El arranque de los servicios y M00 del entorno objetivo siguen pendientes.

## Arranque comprobado en la terminal del equipo

La salida aportada por el usuario confirma Docker Engine 29.1.3 y el arranque exitoso de Supabase CLI 3.5.0 después de los controles de salud. El perfil informa API, Auth, Edge y Storage en el puerto 54321, PostgreSQL en 54322, Studio en 54323 y Mailpit en 54324. El aviso de ausencia de `seed.sql` es coherente con el proyecto vacío de P00. Esta evidencia confirma el arranque observado desde la terminal del equipo. Las consultas independientes desde la sesión de Codex siguen limitadas por sus permisos.

El CLI informó que las escuchas enlazan a todas las interfaces y que algunos servicios locales carecen de autenticación. El perfil queda pendiente de aislamiento de red antes de alojar el ERP. Se omiten las credenciales de desarrollo en esta evidencia. Sigue pendiente el snapshot M00 y la validación funcional de Auth, permisos, Edge y Storage.

La terminal del usuario confirmó `Stopped supabase local development setup.` tras ejecutar `supabase stop` en el directorio de preflight. El CLI conservó los datos locales en un volumen Docker. La instancia queda detenida y el siguiente ensayo depende de verificar puertos limitados a loopback.

La salida de Docker aportada por el usuario confirma que la red dedicada `insignia-preflight-local` publica API (54321), PostgreSQL (54322), Studio (54323), Mailpit (54324) y Analytics (54327) únicamente en `127.0.0.1`. Los demás servicios listados exponen puertos internos de contenedor. La instancia reinició y superó sus controles de salud. El aviso genérico del CLI sobre todas las interfaces sigue apareciendo; las asignaciones efectivas se comprobaron en la salida de Docker. La sesión de Codex aún carece de acceso al daemon.

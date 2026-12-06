# P01 · registro privado de sesión y verificación SQL

La migración M01 crea las entidades del diccionario `sec.app_user` y `sec.session`, con RLS y acceso privado. La evaluación de sesión exige identidad coincidente, AAL2, cuenta activa, versión de permisos vigente y sesión dentro de ambos límites. Calcula el aviso dos minutos antes. La actividad no se renueva al evaluar.

Se ejecutaron nueve casos sintéticos con `npm run test:db` en PostgreSQL embebido 17.5. Cubren identidad, AAL, revocación, cambios de permisos, estado de cuenta, inactividad, límite absoluto, evaluación sin renovación y privilegios ordinarios. Evidencia parcial de EXP-04 y CA-SEG-006/020/026/027/036, con RN-SEG-04 y UI-SEG-06 como referencia del maestro. Quedan pendientes el proveedor Auth, TOTP, el registro server-side al iniciar sesión, la renovación por interacción, el ajuste de inactividad, la interfaz y la verificación en APIs y archivos. El corte permanece en revisión local.

Se seleccionó PGlite 0.4.3 desde la caché npm como dependencia de desarrollo fijada, sin scripts de instalación ni dependencias transitivas. El manifiesto instalado declara Apache-2.0 y PostgreSQL embebido conserva su licencia. El SBOM del árbol npm está en [sbom-local.cdx.json](sbom-local.cdx.json). El motor corre en memoria durante las pruebas y se cierra al terminar. [Licencias de PGlite](https://github.com/electric-sql/electric-pglite#licensing).

Docker sigue denegando acceso y el registro npm no resolvió DNS en esta sesión. La prueba de infraestructura Supabase, M00 del entorno objetivo y las puertas de producción siguen pendientes.

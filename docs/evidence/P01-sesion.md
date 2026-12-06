# P01 · registro privado de sesión y verificación SQL

La migración M01 crea las entidades del diccionario `sec.app_user` y `sec.session`, con RLS y acceso privado. La evaluación de sesión exige identidad coincidente, AAL2, cuenta activa, versión de permisos vigente y sesión dentro de ambos límites. Calcula el aviso dos minutos antes. La actividad no se renueva al evaluar.

Se ejecutaron nueve casos sintéticos con `npm run test:db` en PostgreSQL embebido 17.5. Cubren identidad, AAL, revocación, cambios de permisos, estado de cuenta, inactividad, límite absoluto, evaluación sin renovación y privilegios ordinarios. Evidencia parcial de EXP-04 y CA-SEG-006/020/026/027/036, con RN-SEG-04 y UI-SEG-06 como referencia del maestro. Quedan pendientes el proveedor Auth, TOTP, el registro server-side al iniciar sesión, la renovación por interacción, el ajuste de inactividad, la interfaz y la verificación en APIs y archivos. El corte permanece en revisión local.

Se seleccionó PGlite 0.4.3 desde la caché npm como dependencia de desarrollo fijada, sin scripts de instalación ni dependencias transitivas. El manifiesto instalado declara Apache-2.0 y PostgreSQL embebido conserva su licencia. El SBOM del árbol npm está en [sbom-local.cdx.json](sbom-local.cdx.json). El motor corre en memoria durante las pruebas y se cierra al terminar. [Licencias de PGlite](https://github.com/electric-sql/electric-pglite#licensing).

Docker sigue denegando acceso y el registro npm no resolvió DNS en esta sesión. La prueba de infraestructura Supabase, M00 del entorno objetivo y las puertas de producción siguen pendientes.

## Ciclo de sesión propio

La migración siguiente añade tres funciones privadas para registrar actividad real, listar sesiones propias y revocar una selección por identificador del ERP. La renovación conserva el máximo absoluto. El listado omite identificadores del proveedor. Cada revocación confirmada registra un evento en la misma transacción. La integración de servidor deberá verificar las credenciales y distinguir interacciones de refrescos automáticos antes de llamar al registro de actividad.

Seis casos nuevos de BD para RF-302 / CA-SEG-034 / CP-RF-302, RF-303 / CA-SEG-035 / CP-RF-303 y RF-304 / CA-SEG-036 / CP-RF-304, con RN-SEG-04 y UI-SEG-06. Verifican los límites existentes, aislamiento por usuario, revocación selectiva y múltiple, evento único y reversión si falla la auditoría. Quedan pendientes la conexión con Supabase Auth, la revocación delegada, la configuración de inactividad, la interfaz y la recuperación del borrador. Los criterios se mantienen pendientes de verificación integral.

## Revocación por cambios de seguridad y registro inicial

Dos migraciones privadas de M01 cubren partes de RF-273, RF-288, RF-289 y RF-294, con CA-SEG-005/020/021/026, UI-SEG-01/04 y RN-SEG-01/04. Las modificaciones de cuenta, roles y excepciones avanzan la versión de permisos y revocan las sesiones anteriores. La identidad y el rol propietario tienen protecciones adicionales en BD. Las operaciones administrativas públicas y la auditoría de intentos denegados quedan pendientes.

El registro de sesión requiere AAL2 y la hora de autenticación inicial verificada por el proveedor, posterior al último cambio de seguridad. Una actualización de token no equivale a nuevo inicio. El reintento conserva el vencimiento y un identificador revocado permanece inactivo. El registro bloquea la fila de cuenta mientras lee su versión. Se añade `security_changed_at` como dato técnico interno para distinguir una autenticación nueva de una anterior al cambio; el esquema de aceptación del maestro se conserva.

`npm run ci:local` pasó 41 casos SQL, incluidos siete de revocación por cambios y cuatro de registro. Se usó PostgreSQL embebido 17.5 con datos sintéticos. Falta identificar y verificar la fuente confiable de la hora de autenticación en Supabase Auth, probar concurrencia entre conexiones y conectar el contrato con endpoints y lectura de archivos. La función permanece privada. La instancia Supabase de preflight está detenida y el aislamiento de escuchas precede a la aplicación de migraciones del ERP.

## Conexión con Supabase Auth

Se añadió `public.start_erp_session()` como RPC sin parámetros para el rol `authenticated`. Toma sujeto, identificador de sesión y AAL del contexto JWT que PostgREST autentica y obtiene el inicio original de `auth.sessions.created_at` para ese sujeto. Rechaza cuentas anónimas, AAL1, sesiones de proveedor ausentes o caducadas y sesiones revocadas en el ERP. Devuelve solo vencimiento y aviso. Las tablas y las funciones internas siguen privadas. El contrato de la tabla se cotejó con GoTrue v2.199.0, la versión observada en el preflight. [Sesiones de Supabase](https://supabase.com/docs/guides/auth/sessions) · [Modelo GoTrue v2.199.0](https://github.com/supabase/auth/blob/v2.199.0/internal/models/sessions.go).

El perfil aislado `~/Proyectos/insignia-supabase-preflight` quedó configurado con registro público desactivado y alta/verificación TOTP habilitadas. Google sigue sin configurar. La instancia permanece detenida. No se incorporó esa configuración externa al repositorio ni se aplicaron migraciones al preflight.

`npm run ci:local` pasó 46 casos SQL, cinco nuevos para el puente. El fixture simula la interfaz SQL del esquema administrado y la inyección de claims de PostgREST. Queda pendiente verificar JWT reales, inicio e inscripción TOTP de un usuario sintético, renovación y cierre de sesión en la pila objetivo, revocación en el resto de endpoints y archivos, recuperación, límites de intentos y flujos de invitación. CA-SEG-005/006 y EXP-02/04 siguen pendientes de aceptación integral.

La terminal del equipo confirmó que las siete migraciones se registraron en PostgreSQL 17.12, que existe `start_erp_session()` y que el bloque SQL de comprobación de privilegios completó sin error. El comando `node ops/scripts/test-supabase-auth-preflight.mjs` prepara una cuenta sintética, comprueba registro cerrado, AAL1, TOTP, reintento y revocación, y retira el fixture. Lee las claves locales en memoria y muestra únicamente estados redactados. Su sintaxis se comprobó. La ejecución desde esta sesión se detuvo en la comprobación inicial de Docker, de modo que el resultado del flujo completo sigue pendiente de ejecución desde la terminal del equipo.

La ejecución en la terminal del equipo devolvió cuatro resultados OK: registro público cerrado, contraseña sin sesión ERP en AAL1, TOTP real con AAL2 y registro idempotente, y rechazo de la sesión ERP revocada al reutilizar el mismo JWT. La evidencia corresponde a Supabase local con PostgreSQL 17.12 en la red de preflight limitada a loopback. Los resultados validan este recorrido del puente. La revocación en Storage y otros endpoints, las políticas RLS de módulos, las invitaciones, la recuperación, los límites de intentos y el procedimiento excepcional del propietario siguen pendientes.

## Primer corte web

UI-SEG-01 dispone de acceso por correo y contraseña, inscripción/verificación TOTP y panel privado con estado de sesión. La API protegida agrega `erp_session_status()`, que comprueba la sesión del proveedor y la del ERP. Es de solo lectura y el sondeo de la web no prolonga la inactividad. No se exponen credenciales de servidor al navegador. La verificación SQL incluye pérdida de la sesión del proveedor, revocación empresarial y AAL1.

React 19.2.8, React DOM 19.2.8, Vite 7.3.6 y TypeScript 5.9.3 se fijaron a los artefactos de la caché compatibles con la versión instalada de Node. El lockfile y el SBOM conservan la licencia de cada paquete. La web usa los tokens claro/oscuro de E5 y fuentes del sistema mientras se incorpora Inter autohospedada.

La compilación y el chequeo de tipos se ejecutaron en esta sesión. La prueba visual, el recorrido de la web en Supabase real y la migración del endpoint de estado se comprobarán desde el host con Docker. Los módulos de negocio, PWA, recuperación e invitaciones siguen pendientes. No se cerraron CA.

## Acceso con contraseña para pruebas locales

La migración crea una lista privada vacía. El lanzador del preflight aislado inscribe únicamente cuentas sintéticas creadas para Ventas, Inventario o Contabilidad. El SQL exige una cuenta activa, un correo de fixture, pertenencia solo a los roles admitidos y ausencia de permisos individuales. El inicio de sesión web intenta abrir la sesión empresarial tras verificar la contraseña y solicita TOTP cuando el servidor no admite AAL1. Administrador, Propietario y las cuentas ajenas al preflight mantienen el requisito AAL2. Retirar una cuenta de la lista bloquea inmediatamente su sesión AAL1 en los puntos de entrada protegidos.

Se añadieron pruebas SQL para la lista de acceso, el rol Administrador y cuentas sin acceso local. La aplicación de la migración al Supabase del equipo y la comprobación en el navegador siguen pendientes.

En la terminal del equipo, el lanzador aplicó `20261206055000_sec_local_password_preflight.sql` a PostgreSQL 17.12 en loopback, confirmó 13 migraciones, preparó una cuenta sintética Inventario y arrancó Vite en `127.0.0.1:5173`. Este resultado confirma el despliegue local de la migración y la provisión de la cuenta. La entrada por contraseña en el navegador todavía no fue observada. La evidencia omite el correo y la contraseña generados.

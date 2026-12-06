# P01 · roles y permisos privados

M01 incorpora las cinco entidades de E4 `sec.role`, `sec.permission`, `sec.role_permission`, `sec.user_role` y `sec.user_permission`. La migración crea los seis roles aprobados en S07 §4. El evaluador parte de una sesión vigente y AAL2, compara módulo, acción y campo por coincidencia exacta y aplica denegación prevalente. Una excepción individual puede abarcar un objeto concreto usando su UUID canónico. La decisión inicial sin concesión explícita es denegar.

La matriz conserva sus 23 ámbitos en el maestro. Esta migración siembra los nombres de rol. Cada comando y proyección de los próximos cortes debe traducir el ámbito aplicable a permisos concretos y validar sus reglas de dominio. Quedan pendientes las escrituras de delegación auditadas que incrementan la versión de permisos, los límites monetarios, la administración de roles, la integración con Auth y la aplicación en APIs, búsqueda y exportación.

`npm run ci:local` ejecutó nueve casos de permisos con las tres migraciones aplicadas en orden en PostgreSQL embebido 17.5. Se verificaron los seis roles, denegación por defecto, campo y acción exactos, precedencia de denegación, objeto concreto, revocación, rol inactivo, protección del rol propietario y falta de privilegios directos. El motor y los datos de ensayo se descartan al final.

Referencias parciales: RF-270 / CA-SEG-002 / CP-RF-270, RF-271 / CA-SEG-003 / CP-RF-271, RN-SEG-01 y RN-SEG-02, UI-SEG-02. No se cambia el estado de aceptación de estos requisitos.

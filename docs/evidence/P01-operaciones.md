# P01 · operaciones y auditoría

La migración M01 añade `core.operation` y `sec.audit_event` según el diccionario E4. Una clave repetida con el mismo hash devuelve el estado guardado. Un hash distinto devuelve conflicto. El actor sistema tiene un espacio de claves único mediante PostgreSQL `NULLS NOT DISTINCT`. La confirmación y el asiento de auditoría usan la misma transacción. La auditoría admite nuevas filas y correcciones enlazadas; el historial rechaza modificaciones y borrados.

Referencias del corte: RF-280 / CA-SEG-012 / CP-RF-280 / UI-SEG-05 y RF-298 / CA-SEG-030 / CP-RF-298 / UI-SEG-03. Aplican RN-TRA-01, RN-TRA-03, RN-SEG-03, RN-SEG-05 y RN-CAL-03. Evidencia parcial para RNF-018 y RNF-032. Las dos interfaces y los criterios completos siguen pendientes.

`npm run test:db` ejecuta seis casos sintéticos de este corte en PostgreSQL embebido 17.5 y conserva los nueve de sesión. La suite aplica ambas migraciones en orden en una BD de memoria y verifica reintentos, conflicto, actor sistema, reversión atómica, historial y permisos de rol ordinario. La reversión probada corresponde a la transacción del comando, no a una migración aplicada sobre datos existentes.

Las funciones son privadas y requieren que el comando de dominio autorice la acción antes de invocarlas. Quedan pendientes permisos concretos por campo, conexión con aprobaciones, trazas de denegación fuera del rollback, evento de dominio, consulta por operación desde la aplicación y concurrencia entre conexiones en el entorno objetivo. No se amplía el acceso de clientes ni se actualizan estados de CA a VERIFICADO.

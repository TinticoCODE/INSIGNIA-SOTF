# Contratos de comandos

Referencia documental para los cortes posteriores, según el maestro §5.2 y §7.

- Entrada versionada con `operationId`, `expectedVersion` e `input` validado. Los importes se transportan como cadenas decimales exactas.
- El servidor verifica entorno, sesión, permisos, políticas e invariantes. La misma clave y contenido recuperan el resultado anterior. La misma clave con contenido diferente devuelve conflicto.
- El comando registra cambios relacionados y auditoría en una sola transacción. Los bloqueos se toman en orden estable. Ante pérdida de respuesta se consulta el estado por `operationId`.
- Resultados previstos: `confirmed`, `pending`, `denied`, `conflict` y `unknown`, con códigos estables y errores sin datos personales.
- Para los contratos concretos de cada corte, consultar CA, RN, entidades y dependencias en el [índice de trazabilidad](../../docs/index.md).

# P02 · lotes y kardex de apertura

Se añadió un corte de M03 para UI-INV-02, RF-004, CA-INV-004 y CP-RF-004, con RN-INV-02, RN-TRA-01 y RNF-017/032. Incluye apertura de lotes con costo inicial exacto, salida física manual, saldo por lote y kardex paginado. Las operaciones son transaccionales, idempotentes y auditadas. La salida usa una actualización condicionada al saldo suficiente para que PostgreSQL revalide después de un bloqueo. El historial de lotes y movimientos se protege de modificaciones directas. El RPC de lectura omite costos. El rol propietario tiene permiso inicial para aperturas con costo y los roles propietario, administrador e inventario pueden confirmar salidas.

Se reprodujo una apertura de 20, otra de 5, una salida de 3 y saldo de 22. Se verificó el reintento sin duplicidad, el rechazo de una salida superior al saldo, la ausencia de costo en las lecturas y la denegación de apertura al rol Inventario. La suite usa PostgreSQL embebido con datos sintéticos. El acceso concurrente desde dos conexiones, la verificación del navegador y la aplicación de esta migración al Supabase del equipo siguen pendientes.

El corte manual no implementa recepción de compra, reservas por anticipo, cuarentena operativa, ajuste de costo ni reversión. El enlace a la partida de recepción se añadirá al integrar compras. Los criterios conservan su estado pendiente de aceptación integral.

La terminal del equipo confirmó la aplicación de `20261206052000_inv_stock_ledger.sql` en PostgreSQL 17.12, con destino local `127.0.0.1:54322` y diez migraciones registradas. El bloque de comprobación de RPC y privilegios finalizó correctamente y reportó `inventory_stock(uuid,integer)`. Quedan pendientes el flujo de navegador y la prueba de dos conexiones concurrentes.

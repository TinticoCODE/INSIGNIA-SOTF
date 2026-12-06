# P03 — Categorías de proveedores

Entrega parcial de RF-181 / CA-COM-002: Propietario y Administrador pueden crear categorías y asignar hasta veinte categorías activas a un proveedor. El directorio muestra las categorías y su versión. Contabilidad puede consultar el directorio y categorías, pero no modificarlas; perfiles sin permiso no reciben acciones de edición.

La asignación completa se realiza en una transacción, valida versión para evitar cambios concurrentes, admite reintentos idempotentes y registra valores anteriores y posteriores en auditoría. Crear categorías duplicadas y asignar la misma categoría dos veces se rechaza. No altera contactos ni datos financieros del proveedor.

Las pruebas asignan Termos y Empaques al mismo proveedor, comprueban idempotencia, auditoría, datos visibles y denegación para Contabilidad. La migración `20261206068000_buy_supplier_categories.sql` requiere aplicarse y verificarse en la pila Supabase local antes de probarlo conectado. La demostración conserva los cambios solo en memoria.

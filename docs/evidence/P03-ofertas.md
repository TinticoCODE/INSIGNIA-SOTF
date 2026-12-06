# P03 · Ofertas de compra por cantidad

El corte incluye `buy.offer`, `buy.offer_tier` y la vista **Compras → Ofertas de compra**, con referencias RF-183, CA-COM-004, CP-RF-183 y UI-COM-01. Cada oferta conserva proveedor, SKU, moneda, vigencia, disponibilidad declarada, cantidad mínima y escalas. Las nuevas cotizaciones crean filas independientes. El precio se guarda como decimal exacto y la consulta selecciona el tramo aplicable. Ofertas vencidas o sin vigencia confirmada se conservan en el historial y no devuelven un precio aplicable.

El servidor valida la sesión y separa consulta operativa de consulta de costos. Inventario y Administrador consultan metadatos de la oferta. Propietario y Contabilidad consultan costos; la configuración inicial de alta se limita al Propietario. Se preservó el esquema de permisos de S07. En la demo se pueden crear ofertas ficticias sin modificar Supabase.

Se comprobaron precios para cantidades de 10 y 50, vigencia desconocida, mínimo, disponibilidad, reintento idempotente, precio COP no fraccionario y ocultación de costos. Este alcance no cubre costos de flete, comparación integral, órdenes ni recepciones. La validación del navegador y la aplicación de la migración en el Supabase del equipo siguen pendientes.

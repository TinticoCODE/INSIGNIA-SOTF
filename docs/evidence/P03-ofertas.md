# P03 · Ofertas de compra por cantidad

El corte incluye `buy.offer`, `buy.offer_tier` y la vista **Compras → Ofertas de compra**, con referencias RF-183, CA-COM-004, CP-RF-183 y UI-COM-01. Cada oferta conserva proveedor, SKU, moneda, vigencia, disponibilidad declarada, cantidad mínima y escalas. Las nuevas cotizaciones crean filas independientes. El precio se guarda como decimal exacto y la consulta selecciona el tramo aplicable. Ofertas vencidas o sin vigencia confirmada se conservan en el historial y no devuelven un precio aplicable.

El servidor valida la sesión y separa consulta operativa de consulta de costos. Inventario y Administrador consultan metadatos de la oferta. Propietario y Contabilidad consultan costos; la configuración inicial de alta se limita al Propietario. Se preservó el esquema de permisos de S07. En la demo se pueden crear ofertas ficticias sin modificar Supabase.

Se comprobaron precios para cantidades de 10 y 50, vigencia desconocida, mínimo, disponibilidad, reintento idempotente, precio COP no fraccionario y ocultación de costos. Este alcance no cubre costos de flete, comparación integral, órdenes ni recepciones. La validación del navegador y la aplicación de la migración en el Supabase del equipo siguen pendientes.

## De oferta a borrador

El flujo añade una o más ofertas vigentes a un borrador de compra. El servidor exige el mismo proveedor y moneda, un SKU distinto por partida y cantidades dentro de MOQ y disponibilidad. Selecciona la escala y guarda una copia exacta del precio, audita y devuelve el mismo borrador en un reintento. El subtotal es una estimación en la moneda original, visible solo a roles con permiso de costo.

Decisión del corte M03: el registro `buy.purchase_order` permite política vacía únicamente en estado borrador. La restricción existente limita esta implementación a borradores sin compromiso financiero ni recepción. No se crean políticas ficticias, tasas de cambio, movimientos de inventario ni gastos. La confirmación de la orden dependerá de política, presupuesto y autorizaciones reales. Se preservan RF-187/188 y CA-COM-008/009 como aceptación parcial.

Las pruebas usaron PostgreSQL embebido y verificaron subtotal decimal exacto, escala, ausencia de efectos en stock, reintento, rechazo por MOQ y proveedores mezclados, y ocultación de costos. La demo reproduce el flujo con datos ficticios. Queda pendiente ejecutar la migración y comprobar el recorrido web en el Supabase del equipo.

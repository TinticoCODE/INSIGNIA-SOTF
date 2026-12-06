# P03 — Ciclo de borrador de compra

Esta entrega amplía RF-188 / CA-COM-009 de forma parcial. El sistema presenta los estados comercial, financiero y logístico por separado. El Propietario puede cancelar un borrador sin compromiso ni recepción; la transición se bloquea ante una versión desactualizada, deja evento de auditoría y conserva la orden y sus partidas. Un reintento con la misma clave devuelve el mismo resultado. Inventario puede consultar el historial, pero no ve el costo ni puede cancelar.

La cancelación no crea pagos, compromisos, documentos, recepción ni movimientos de inventario. El borrador cancelado conserva sus partidas para consulta, y su subtotal deja de aparecer. La interfaz solo ofrece cancelar mientras el servidor informa permiso y la orden conserva estado `draft`.

La migración `20261206062000_buy_cancel_purchase_draft.sql` requiere aplicarse y verificarse en la pila Supabase local del equipo mediante `bash ~/Proyectos/insignia-erp/ops/scripts/verify-supabase-preflight.sh`. La suite PGlite prueba autorización, reintento, auditoría, conservación de partidas, costo oculto, conflicto de versión y ausencia de cambios de stock. Eso no equivale a una prueba concurrente en PostgreSQL del equipo ni a completar RF-188, cuyo ciclo completo depende de política aprobada, presupuesto, pagos y recepciones reales.

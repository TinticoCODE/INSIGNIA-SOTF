# P02 · Catálogo inicial de inventario

El corte de UI-INV-01 incorpora categorías de mercancía e insumos, fichas de producto, variantes con SKU único, filtros de búsqueda y paginación de 25. Los metadatos y las escrituras pasan por los RPC del servidor y la sesión ERP vigente. Los seis roles base pueden consultar el catálogo. Propietario, administrador e inventario tienen permiso de creación dentro del alcance del catálogo, según la matriz S07 §4. La configuración local de fixtures asigna Inventario únicamente a las nuevas cuentas sintéticas. El resto de cuentas conserva sus permisos.

Las escrituras de creación comparten la transacción con la auditoría y devuelven el resultado original al reintentar con la misma clave y contenido. Se validaron SQL y compilación local. La migración está pendiente de prueba en el Supabase del equipo, incluido el recorrido de la interfaz.

Evidencia parcial para RF-001, RF-002 y RF-012, CA-INV-001/002/012, CP-RF-001/002/012, RN-INV-01, RN-TRA-01 y RN-SEG-02. Quedan pendientes edición, desactivación, jerarquía de categorías, activos, proveedores y lotes. El catálogo inicial no modifica existencias. Los criterios se mantienen pendientes de aceptación integral.

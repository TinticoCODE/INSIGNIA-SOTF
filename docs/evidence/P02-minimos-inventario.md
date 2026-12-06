# P02 — Mínimos y disponibilidad

Entrega parcial de RF-010 / CA-INV-010: cada variante activa muestra las unidades disponibles, reservadas y en cuarentena por separado. El mínimo predeterminado es 5 y puede configurarse como entero no negativo por Propietario, Administrador o Inventario. Disponible excluye las unidades reservadas y en cuarentena. La alerta se calcula con la condición `disponible <= mínimo`, de modo que con mínimo 5 se activa en 5 y 4, y se resuelve al recuperar 6.

La condición se deriva del saldo actual al consultar el módulo; no se duplica saldo ni se generan compras, compromisos o alertas permanentes. La configuración guarda versión e historial de auditoría; una actualización con versión antigua se rechaza. El módulo no registra recepción ni modifica existencias.

Las pruebas cubren el ciclo 6 → 5 → 4 → 6, mínimo predeterminado, actualización idempotente, auditoría, conflicto de versión y denegación de edición a Ventas. La migración `20261206067000_inv_stock_minimums.sql` requiere aplicación y verificación en la pila Supabase local para comprobar el endpoint real.

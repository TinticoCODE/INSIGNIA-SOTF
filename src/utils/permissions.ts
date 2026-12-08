import type { NavSection, UserRole } from '../types/erp';

export const ROLE_ACCESS: Record<UserRole, NavSection[] | 'ALL'> = {
  Propietario: 'ALL',
  Administrador: [
    'dashboard',
    'ventas',
    'produccion',
    'inventario',
    'clientes',
    'proveedores',
    'finanzas',
    'marketing',
    'reportes',
    'calculadora',
    'punto_equilibrio',
  ],
  Vendedor: ['dashboard', 'ventas', 'clientes', 'calculadora', 'punto_equilibrio', 'marketing'],
  Producción: ['dashboard', 'produccion', 'inventario', 'ventas'],
  Inventario: ['dashboard', 'inventario', 'proveedores'],
  Contabilidad: ['dashboard', 'finanzas', 'utilidades', 'punto_equilibrio', 'reportes'],
};

export function canAccessSection(role: UserRole, section: NavSection): boolean {
  const allowed = ROLE_ACCESS[role];
  if (allowed === 'ALL') return true;
  return allowed.includes(section);
}

export function canDistributeProfit(role: UserRole): boolean {
  return role === 'Propietario' || role === 'Contabilidad';
}

export function canReverseAccounting(role: UserRole): boolean {
  return role === 'Propietario' || role === 'Administrador' || role === 'Contabilidad';
}

export function canManageSecurity(role: UserRole): boolean {
  return role === 'Propietario';
}

/**
 * Puede ver indicadores financieros globales en el Dashboard:
 * utilidad neta, dinero disponible, por cobrar, gastos, margen y valorización monetaria.
 */
export function canViewFinancialMetrics(role: UserRole): boolean {
  return role === 'Propietario' || role === 'Administrador' || role === 'Contabilidad';
}

/**
 * Puede ver métricas de ventas (ventas del mes, gráfica de ingresos, meta mensual).
 */
export function canViewSalesMetrics(role: UserRole): boolean {
  return (
    role === 'Propietario' ||
    role === 'Administrador' ||
    role === 'Contabilidad' ||
    role === 'Vendedor'
  );
}

/**
 * Puede ver métricas operativas de taller/producción (pedidos activos en taller, carga).
 */
export function canViewWorkshopMetrics(role: UserRole): boolean {
  return (
    role === 'Propietario' ||
    role === 'Administrador' ||
    role === 'Vendedor' ||
    role === 'Producción'
  );
}

/**
 * Puede operar movimientos de finanzas (gastos, activos, inyección de capital, transferencias, fondos).
 */
export function canManageFinance(role: UserRole): boolean {
  return role === 'Propietario' || role === 'Administrador' || role === 'Contabilidad';
}

/**
 * Puede gestionar inventario y compras a proveedores.
 */
export function canManageInventory(role: UserRole): boolean {
  return (
    role === 'Propietario' ||
    role === 'Administrador' ||
    role === 'Inventario' ||
    role === 'Producción'
  );
}

/**
 * Puede crear o cancelar pedidos/ventas.
 */
export function canManageSales(role: UserRole): boolean {
  return role === 'Propietario' || role === 'Administrador' || role === 'Vendedor';
}

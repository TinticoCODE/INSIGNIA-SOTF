import React, { useState } from 'react';
import {
  LayoutDashboard,
  ShoppingBag,
  Users,
  Package,
  Truck,
  BarChart3,
  Calculator,
  Settings,
  Sun,
  Moon,
  Flame,
  X,
  Kanban,
  Wallet,
  PieChart,
  Megaphone,
  Shield,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Scale,
} from 'lucide-react';
import type { NavSection } from '../../types/erp';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { ROLE_ACCESS } from '../../utils/permissions';

interface SidebarProps {
  active: NavSection;
  onSelect: (section: NavSection) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.FC<{ className?: string }>;
}

const GROUPS: { title?: string; items: NavItem[] }[] = [
  {
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    title: 'OPERACIÓN',
    items: [
      { id: 'ventas', label: 'Ventas y Pedidos', icon: ShoppingBag },
      { id: 'produccion', label: 'Producción (Kanban)', icon: Kanban },
      { id: 'clientes', label: 'Clientes (CRM)', icon: Users },
    ],
  },
  {
    title: 'CATÁLOGO Y STOCK',
    items: [
      { id: 'inventario', label: 'Inventario', icon: Package },
      { id: 'proveedores', label: 'Proveedores y Compras', icon: Truck },
    ],
  },
  {
    title: 'FINANZAS Y CRECIMIENTO',
    items: [
      { id: 'finanzas', label: 'Finanzas y Caja', icon: Wallet },
      { id: 'utilidades', label: 'Distribución Utilidades', icon: PieChart },
      { id: 'marketing', label: 'Marketing', icon: Megaphone },
    ],
  },
  {
    title: 'ANÁLISIS Y SISTEMA',
    items: [
      { id: 'reportes', label: 'Reportes', icon: BarChart3 },
      { id: 'calculadora', label: 'Calculadora Costos', icon: Calculator },
      { id: 'punto_equilibrio', label: 'Punto de Equilibrio', icon: Scale },
      { id: 'seguridad', label: 'Usuarios y Auditoría', icon: Shield },
      { id: 'configuracion', label: 'Configuración', icon: Settings },
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  active,
  onSelect,
  mobileOpen,
  onCloseMobile,
}) => {
  const { settings, updateSettings } = useStore();
  const { user, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const isLight = settings.theme === 'light';

  const displayName = user?.displayName || settings.userName;
  const displayEmail = user?.email || settings.userEmail;

  const initials = displayName
    .split(' ')
    .map((s) => s[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={onCloseMobile}
        />
      )}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex flex-col border-r transition-all duration-200 lg:static lg:translate-x-0 ${
          collapsed ? 'w-[68px]' : 'w-[228px]'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}
        style={{
          backgroundColor: 'var(--bg-sidebar)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Brand Header */}
        <div className="flex items-center justify-between px-3.5 py-4">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-600 to-rose-500 text-white shadow-sm">
              <Flame className="h-4 w-4" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p
                  className="truncate text-sm font-semibold tracking-tight"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {settings.businessName}
                </p>
                <p className="text-[10px] text-zinc-500">Grabado Láser ERP</p>
              </div>
            )}
          </div>
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="hidden rounded-md p-1 text-zinc-400 hover:text-zinc-200 lg:inline-flex"
            title={collapsed ? 'Expandir menú' : 'Contraer menú'}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
          <button
            onClick={onCloseMobile}
            className="rounded-md p-1 text-zinc-400 hover:text-zinc-200 lg:hidden"
            aria-label="Cerrar menú"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-3 overflow-y-auto px-2.5 py-2">
          {GROUPS.map((group, idx) => {
            const allowed = ROLE_ACCESS[settings.userRole];
            const visibleItems =
              allowed === 'ALL'
                ? group.items
                : group.items.filter((it) => allowed.includes(it.id));
            if (visibleItems.length === 0) return null;
            return (
              <div key={idx} className="space-y-1">
                {group.title && !collapsed && (
                  <p className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    {group.title}
                  </p>
                )}
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = active === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        onSelect(item.id);
                        onCloseMobile();
                      }}
                      title={collapsed ? item.label : undefined}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] font-medium transition-colors ${
                        collapsed ? 'justify-center' : ''
                      } ${
                        isActive
                          ? 'bg-[#3B1D22] text-[#F87171]'
                          : 'text-zinc-400 hover:bg-zinc-800/40 hover:text-zinc-200'
                      }`}
                    >
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? 'text-[#F87171]' : 'text-zinc-400'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="space-y-2 border-t p-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            onClick={() => updateSettings({ theme: isLight ? 'dark' : 'light' })}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[12.5px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800/40 hover:text-zinc-200 ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            {isLight ? <Moon className="h-4 w-4 shrink-0" /> : <Sun className="h-4 w-4 shrink-0" />}
            {!collapsed && <span>{isLight ? 'Modo oscuro' : 'Modo claro'}</span>}
          </button>

          <div
            className={`flex items-center gap-2.5 rounded-xl border p-2 ${
              collapsed ? 'justify-center' : ''
            }`}
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={displayName}
                className="h-7 w-7 shrink-0 rounded-full object-cover"
              />
            ) : (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[11px] font-semibold text-zinc-200">
                {initials || 'IE'}
              </div>
            )}
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  {displayName}
                </p>
                <p className="truncate text-[10px] text-zinc-500">
                  {settings.userRole} · {displayEmail}
                </p>
              </div>
            )}
          </div>

          {!collapsed && settings.userRole !== 'Propietario' && (
            <button
              type="button"
              onClick={() => updateSettings({ userRole: 'Propietario' })}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-600/15 px-2.5 py-1.5 text-[11px] font-semibold text-violet-300 hover:bg-violet-600/25"
              title="Restaurar vista de Propietario"
            >
              <Shield className="h-3 w-3" /> Volver a Propietario
            </button>
          )}

          <button
            onClick={() => logout()}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-red-400 transition-colors hover:bg-red-500/10 ${
              collapsed ? 'justify-center' : ''
            }`}
            title="Cerrar sesión"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!collapsed && <span>Cerrar sesión</span>}
          </button>
        </div>
      </aside>
    </>
  );
};

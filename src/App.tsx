import React, { useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { StoreProvider, useStore } from './context/StoreContext';
import type { NavSection } from './types/erp';
import { canAccessSection } from './utils/permissions';
import { LoginView } from './components/auth/LoginView';
import { Sidebar } from './components/layout/Sidebar';
import { Topbar } from './components/layout/Topbar';
import { DashboardView } from './components/dashboard/DashboardView';
import { VentasView } from './components/ventas/VentasView';
import { ProduccionView } from './components/produccion/ProduccionView';
import { InventarioView } from './components/inventario/InventarioView';
import { ClientesView } from './components/clientes/ClientesView';
import { ProveedoresView } from './components/proveedores/ProveedoresView';
import { FinanzasView } from './components/finanzas/FinanzasView';
import { UtilidadesView } from './components/utilidades/UtilidadesView';
import { MarketingView } from './components/marketing/MarketingView';
import { ReportesView } from './components/reportes/ReportesView';
import { CalculadoraView } from './components/calculadora/CalculadoraView';
import { PuntoEquilibrioView } from './components/equilibrio/PuntoEquilibrioView';
import { SeguridadView } from './components/seguridad/SeguridadView';
import { ConfiguracionView } from './components/configuracion/ConfiguracionView';
import { OnboardingWizard } from './components/onboarding/OnboardingWizard';

const AppShell: React.FC = () => {
  const { settings, cloudReady } = useStore();
  const [active, setActive] = useState<NavSection>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [manualOnboarding, setManualOnboarding] = useState(false);
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  const [posCustomerId, setPosCustomerId] = useState<string | null>(null);
  const [posInitialStatus, setPosInitialStatus] = useState<'COTIZACION' | 'PENDIENTE_DISENO' | null>(null);

  // Redirigir automáticamente si cambia el rol activo y el módulo actual no está permitido
  useEffect(() => {
    if (!canAccessSection(settings.userRole, active)) {
      setActive('dashboard');
    }
  }, [settings.userRole, active]);

  const handleSelectSection = (section: NavSection) => {
    if (!canAccessSection(settings.userRole, section)) {
      setAccessNotice(
        `Acceso restringido: el rol "${settings.userRole}" no tiene permisos para este módulo.`
      );
      setTimeout(() => setAccessNotice(null), 4000);
      return;
    }
    setAccessNotice(null);
    setActive(section);
  };

  const handleStartInvoiceForCustomer = (customerId: string) => {
    if (!canAccessSection(settings.userRole, 'ventas')) {
      handleSelectSection('ventas');
      return;
    }
    setPosCustomerId(customerId);
    setPosInitialStatus('PENDIENTE_DISENO');
    setActive('ventas');
  };

  const handleStartQuote = () => {
    if (!canAccessSection(settings.userRole, 'ventas')) {
      handleSelectSection('ventas');
      return;
    }
    setPosInitialStatus('COTIZACION');
    setActive('ventas');
  };

  const isAllowed = canAccessSection(settings.userRole, active);

  return (
    <div className="flex min-h-screen w-full" style={{ backgroundColor: 'var(--bg-app)' }}>
      <Sidebar
        active={active}
        onSelect={handleSelectSection}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onOpenMobile={() => setMobileOpen(true)} onNavigate={handleSelectSection} />
        <main className="flex-1 p-4 sm:p-6">
          {accessNotice && (
            <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
              {accessNotice}
            </div>
          )}
          {!isAllowed ? (
            <div
              className="mx-auto max-w-md space-y-3 rounded-xl border p-6 text-center text-xs"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <p className="text-sm font-semibold text-amber-300">Acceso Restringido</p>
              <p className="text-zinc-400">
                El rol activo (<strong>{settings.userRole}</strong>) no cuenta con permisos para acceder a este módulo.
              </p>
              <button
                onClick={() => setActive('dashboard')}
                className="rounded-lg bg-violet-600 px-4 py-2 font-semibold text-white hover:bg-violet-500"
              >
                Ir al Dashboard
              </button>
            </div>
          ) : (
            <>
              {active === 'dashboard' && (
                <DashboardView onNavigate={handleSelectSection} onStartQuote={handleStartQuote} />
              )}
              {active === 'ventas' && (
                <VentasView
                  initialCustomerId={posCustomerId}
                  initialOrderStatus={posInitialStatus}
                  onClearInitialCustomer={() => {
                    setPosCustomerId(null);
                    setPosInitialStatus(null);
                  }}
                />
              )}
              {active === 'produccion' && <ProduccionView />}
              {active === 'inventario' && <InventarioView />}
              {active === 'clientes' && (
                <ClientesView onGenerateInvoice={handleStartInvoiceForCustomer} />
              )}
              {active === 'proveedores' && <ProveedoresView />}
              {active === 'finanzas' && <FinanzasView />}
              {active === 'utilidades' && <UtilidadesView />}
              {active === 'marketing' && <MarketingView />}
              {active === 'reportes' && <ReportesView />}
              {active === 'calculadora' && <CalculadoraView />}
              {active === 'punto_equilibrio' && <PuntoEquilibrioView />}
              {active === 'seguridad' && <SeguridadView />}
              {active === 'configuracion' && (
                <ConfiguracionView onOpenOnboarding={() => setManualOnboarding(true)} />
              )}
            </>
          )}
        </main>
      </div>

      {(manualOnboarding ||
        (cloudReady && !settings.onboardingCompleted && settings.userRole === 'Propietario')) && (
        <OnboardingWizard onClose={() => setManualOnboarding(false)} />
      )}
    </div>
  );
};

const AuthGate: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0D0E12] text-xs text-zinc-400">
        Verificando sesión de Google...
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  return (
    <StoreProvider>
      <AppShell />
    </StoreProvider>
  );
};

export function App() {
  return (
    <AuthProvider>
      <AuthGate />
    </AuthProvider>
  );
}

export default App;

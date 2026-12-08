import React, { useState } from 'react';
import { Shield, Download, Upload, History, UserPlus, CheckCircle2, Cloud, RotateCcw, Trash2, Save } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import type { UserRole } from '../../types/erp';
import { formatDateShort, formatMoney } from '../../utils/format';

const ROLES: { role: UserRole; permissions: string }[] = [
  { role: 'Propietario', permissions: 'Acceso total, utilidades, auditoría y configuración' },
  { role: 'Administrador', permissions: 'Ventas, inventario, clientes, proveedores y reportes' },
  { role: 'Vendedor', permissions: 'POS, cotizaciones, clientes y WhatsApp' },
  { role: 'Producción', permissions: 'Tablero Kanban, diseños, tiempos y mermas' },
  { role: 'Inventario', permissions: 'Productos, Kardex, compras y stock mínimo' },
  { role: 'Contabilidad', permissions: 'Finanzas, libro diario, gastos y reportes' },
];

export const SeguridadView: React.FC = () => {
  const {
    settings,
    auditLogs,
    teamMembers,
    updateSettings,
    addTeamMember,
    toggleTeamMember,
    restoreBackup,
    autoSnapshots,
    createAutoSnapshot,
    restoreAutoSnapshot,
    deleteAutoSnapshot,
    categories,
    products,
    engravingServices,
    movements,
    customers,
    suppliers,
    orders,
    purchaseOrders,
    accounts,
    expenses,
    assets,
    ledger,
    funds,
    campaigns,
  } = useStore();
  const { user, isDemoMode } = useAuth();

  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<UserRole>('Vendedor');
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string;
    exportedAt?: string;
    counts: { label: string; count: number }[];
    raw: Record<string, unknown>;
  } | null>(null);

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberName.trim()) return;
    addTeamMember({ name: memberName.trim(), email: memberEmail.trim(), role: memberRole });
    setMemberName('');
    setMemberEmail('');
  };

  const handleExportBackup = () => {
    const data = {
      exportedAt: new Date().toISOString(),
      ownerUid: user?.uid,
      ownerEmail: user?.email,
      categories,
      products,
      engravingServices,
      movements,
      customers,
      suppliers,
      orders,
      purchaseOrders,
      accounts,
      expenses,
      assets,
      ledger,
      funds,
      campaigns,
      teamMembers,
      auditLogs,
      settings,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo_insignia_erp_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setLastBackupAt(new Date().toLocaleString('es-CO'));
  };

  const handleRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreError(null);
    setRestoreSuccess(null);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          setRestoreError('Archivo inválido: el respaldo debe ser un objeto JSON estructurado.');
          return;
        }

        const requiredCollections = ['products', 'orders', 'accounts'] as const;
        const missing = requiredCollections.filter((k) => !Array.isArray(parsed[k]));
        if (missing.length > 0) {
          setRestoreError(
            `Respaldo incompleto o corrupto: faltan o son inválidas las colecciones obligatorias (${missing.join(', ')}).`
          );
          return;
        }

        const optionalArrayKeys = [
          'categories',
          'engravingServices',
          'movements',
          'customers',
          'suppliers',
          'purchaseOrders',
          'expenses',
          'assets',
          'ledger',
          'funds',
          'campaigns',
          'teamMembers',
          'auditLogs',
        ] as const;

        const invalidArrays = optionalArrayKeys.filter(
          (k) => parsed[k] !== undefined && !Array.isArray(parsed[k])
        );
        if (invalidArrays.length > 0) {
          setRestoreError(
            `Respaldo corrupto: formato inválido en ${invalidArrays.join(', ')}.`
          );
          return;
        }

        // Validación estructural de registros críticos
        const badProduct = (parsed.products as unknown[]).find(
          (p) =>
            !p ||
            typeof p !== 'object' ||
            typeof (p as Record<string, unknown>).id !== 'string' ||
            typeof (p as Record<string, unknown>).stock_current !== 'number'
        );
        if (badProduct) {
          setRestoreError('Respaldo corrupto: uno o más productos tienen datos incompletos o inválidos.');
          return;
        }

        const badOrder = (parsed.orders as unknown[]).find(
          (o) =>
            !o ||
            typeof o !== 'object' ||
            typeof (o as Record<string, unknown>).id !== 'string' ||
            !Array.isArray((o as Record<string, unknown>).items)
        );
        if (badOrder) {
          setRestoreError('Respaldo corrupto: uno o más pedidos tienen estructura inválida.');
          return;
        }

        const badAccount = (parsed.accounts as unknown[]).find(
          (a) =>
            !a ||
            typeof a !== 'object' ||
            typeof (a as Record<string, unknown>).id !== 'string' ||
            typeof (a as Record<string, unknown>).balance !== 'number'
        );
        if (badAccount) {
          setRestoreError('Respaldo corrupto: una o más cuentas financieras tienen saldo inválido.');
          return;
        }

        const counts: { label: string; count: number }[] = [
          { label: 'Productos', count: parsed.products.length },
          { label: 'Pedidos', count: parsed.orders.length },
          { label: 'Clientes', count: Array.isArray(parsed.customers) ? parsed.customers.length : 0 },
          { label: 'Proveedores', count: Array.isArray(parsed.suppliers) ? parsed.suppliers.length : 0 },
          { label: 'Compras', count: Array.isArray(parsed.purchaseOrders) ? parsed.purchaseOrders.length : 0 },
          { label: 'Cuentas', count: parsed.accounts.length },
          { label: 'Gastos', count: Array.isArray(parsed.expenses) ? parsed.expenses.length : 0 },
          { label: 'Activos', count: Array.isArray(parsed.assets) ? parsed.assets.length : 0 },
          { label: 'Libro Diario', count: Array.isArray(parsed.ledger) ? parsed.ledger.length : 0 },
          { label: 'Fondos', count: Array.isArray(parsed.funds) ? parsed.funds.length : 0 },
          { label: 'Movimientos', count: Array.isArray(parsed.movements) ? parsed.movements.length : 0 },
          { label: 'Campañas', count: Array.isArray(parsed.campaigns) ? parsed.campaigns.length : 0 },
        ];

        setPendingRestore({
          fileName: file.name,
          exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : undefined,
          counts,
          raw: parsed,
        });
      } catch {
        setRestoreError(
          'Archivo JSON corrupto o ilegible. No se modificó ningún dato del sistema.'
        );
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Usuarios, Roles y Auditoría
          </h2>
          <p className="text-xs text-zinc-500">
            Datos y usuarios aislados por sesión de Google ({user?.email})
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
            <Upload className="h-3.5 w-3.5" /> Restaurar Respaldo
            <input
              type="file"
              accept="application/json"
              onChange={handleRestoreFile}
              className="hidden"
            />
          </label>
          <button
            onClick={handleExportBackup}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Download className="h-3.5 w-3.5" /> Descargar Copia de Seguridad (JSON)
          </button>
        </div>
      </div>

      {/* Connected Google Account Banner */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-[#22C55E]">
            <Cloud className="h-4 w-4" />
          </div>
          <div>
            <p className="text-xs font-semibold text-zinc-100">
              Sesión activa: {user?.displayName} ({user?.email})
            </p>
            <p className="text-[11px] text-zinc-400">
              Espacio privado UID: <span className="font-mono text-zinc-300">{user?.uid}</span> ·{' '}
              {isDemoMode
                ? 'Modo Local (permisos y copias en este navegador; requiere Google para nube)'
                : 'Sincronizado en Firestore'}
              {lastBackupAt && ` · Última copia: ${lastBackupAt}`}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-[#22C55E]">
          <CheckCircle2 className="h-3.5 w-3.5" /> Datos Aislados
        </span>
      </div>

      {restoreError && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
          <strong>Error al validar respaldo:</strong> {restoreError}
        </div>
      )}

      {restoreSuccess && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs text-emerald-300">
          {restoreSuccess}
        </div>
      )}

      {pendingRestore && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs">
          <p className="font-semibold text-amber-300">
            Vista previa verificada: {pendingRestore.fileName}
            {pendingRestore.exportedAt ? ` (${formatDateShort(pendingRestore.exportedAt)})` : ''}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {pendingRestore.counts.map((c) => (
              <div
                key={c.label}
                className="flex items-center justify-between rounded bg-[#0D0E12]/60 px-2.5 py-1 text-[11px]"
              >
                <span className="text-zinc-400">{c.label}</span>
                <strong className="text-zinc-100">{c.count}</strong>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => {
                restoreBackup(pendingRestore.raw);
                setRestoreSuccess(
                  `Respaldo "${pendingRestore.fileName}" restaurado correctamente con validación completa.`
                );
                setPendingRestore(null);
              }}
              className="rounded-lg bg-[#22C55E] px-3 py-1.5 font-semibold text-zinc-950"
            >
              Confirmar Restauración
            </button>
            <button
              onClick={() => setPendingRestore(null)}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-300"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Automatic Restore Points (Last 5 Snapshots) */}
      <div
        className="space-y-3 rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <History className="h-4 w-4 text-[#22C55E]" />
              Puntos de Restauración Automáticos (Últimos 5)
            </h3>
            <p className="text-[11px] text-zinc-500">
              Se crean automáticamente cada 5 minutos con actividad y antes de cada restauración o reinicio
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              createAutoSnapshot('Punto manual guardado por usuario');
              setRestoreSuccess('Punto de restauración guardado correctamente.');
              setTimeout(() => setRestoreSuccess(null), 4000);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-[#22C55E] hover:bg-emerald-500/20"
          >
            <Save className="h-3.5 w-3.5" /> Crear Punto Ahora
          </button>
        </div>

        {autoSnapshots.length === 0 ? (
          <p className="text-xs text-zinc-500">
            Aún no hay puntos guardados. Haz clic en "Crear Punto Ahora" o continúa operando normalmente.
          </p>
        ) : (
          <div className="space-y-2">
            {autoSnapshots.map((snap) => (
              <div
                key={snap.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#0D0E12]/70 px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-medium text-zinc-100">{snap.reason}</p>
                  <p className="text-[11px] text-zinc-400">
                    {formatDateShort(snap.createdAt)} · {snap.productsCount} prod. ·{' '}
                    {snap.ordersCount} pedidos · Caja:{' '}
                    {formatMoney(
                      snap.cashBalance,
                      settings.currency,
                      settings.exchangeRateCopPerUsd
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const res = restoreAutoSnapshot(snap.id);
                      if (res.ok) {
                        setRestoreSuccess(
                          `Sistema restaurado al punto "${snap.reason}" (${formatDateShort(snap.createdAt)}).`
                        );
                      } else {
                        setRestoreError(res.error || 'No se pudo restaurar el punto.');
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-violet-600/20 px-2.5 py-1 text-[11px] font-semibold text-violet-300 hover:bg-violet-600/30"
                  >
                    <RotateCcw className="h-3 w-3" /> Restaurar
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteAutoSnapshot(snap.id)}
                    className="text-zinc-500 hover:text-red-400"
                    title="Eliminar punto"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Team Members for this Google Account */}
      <div
        className="space-y-4 rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <UserPlus className="h-4 w-4 text-violet-400" /> Usuarios Propios de esta Cuenta
        </h3>

        <form onSubmit={handleAddMember} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <input
            required
            placeholder="Nombre del colaborador"
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            type="email"
            placeholder="Correo (opcional)"
            value={memberEmail}
            onChange={(e) => setMemberEmail(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <select
            value={memberRole}
            onChange={(e) => setMemberRole(e.target.value as UserRole)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          >
            {ROLES.map((r) => (
              <option key={r.role} value={r.role}>
                {r.role}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            + Agregar Usuario
          </button>
        </form>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {(teamMembers || []).map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#0D0E12] p-3 text-xs"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold text-zinc-100">{m.name}</p>
                <p className="truncate text-[11px] text-zinc-400">
                  {m.role} {m.email && `· ${m.email}`}
                </p>
              </div>
              <button
                onClick={() => toggleTeamMember(m.id)}
                className={`rounded px-2 py-1 text-[10px] font-semibold ${
                  m.active
                    ? 'bg-emerald-500/15 text-[#22C55E]'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {m.active ? 'Activo' : 'Inactivo'}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Role Selector */}
      <div
        className="space-y-3 rounded-xl border p-5"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
          <Shield className="h-4 w-4 text-[#22C55E]" /> Rol Activo de Operación
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {ROLES.map((r) => {
            const active = settings.userRole === r.role;
            return (
              <button
                key={r.role}
                onClick={() => updateSettings({ userRole: r.role })}
                className={`rounded-lg border p-3 text-left text-xs transition ${
                  active
                    ? 'border-[#F87171]/60 bg-[#3B1D22]/60 text-zinc-100'
                    : 'border-zinc-800 bg-[#0D0E12] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <p className="font-semibold text-zinc-100">{r.role}</p>
                <p className="mt-1 text-[11px] text-zinc-400">{r.permissions}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Audit Log */}
      <div
        className="overflow-x-auto rounded-xl border"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-3">
          <History className="h-4 w-4 text-blue-400" />
          <h3 className="text-xs font-semibold text-zinc-100">Bitácora de Auditoría</h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-2.5">Fecha</th>
              <th className="px-4 py-2.5">Usuario / Rol</th>
              <th className="px-4 py-2.5">Módulo</th>
              <th className="px-4 py-2.5">Acción</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {auditLogs.slice(0, 20).map((log) => (
              <tr key={log.id}>
                <td className="px-4 py-2.5 text-zinc-400">{formatDateShort(log.created_at)}</td>
                <td className="px-4 py-2.5 text-zinc-200">
                  {log.user_name} <span className="text-zinc-500">({log.role})</span>
                </td>
                <td className="px-4 py-2.5 text-violet-300">{log.module}</td>
                <td className="px-4 py-2.5 text-zinc-300">{log.action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

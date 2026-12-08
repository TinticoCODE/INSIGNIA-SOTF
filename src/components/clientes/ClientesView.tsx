import React, { useState } from 'react';
import { Plus, Phone, Mail, MapPin, ShoppingBag, MessageCircle, Receipt, History, X, Search } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { Customer, CustomerSegment } from '../../types/erp';
import { formatDateShort, formatMoney } from '../../utils/format';
import { WhatsAppModal } from '../common/WhatsAppModal';
import { getCustomerDirectTemplates } from '../../utils/whatsapp';

interface ClientesViewProps {
  onGenerateInvoice?: (customerId: string) => void;
}

export const ClientesView: React.FC<ClientesViewProps> = ({ onGenerateInvoice }) => {
  const { customers, orders, settings, addCustomer } = useStore();
  const [showForm, setShowForm] = useState(false);
  const [dupError, setDupError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [custPage, setCustPage] = useState(1);
  const CUST_PAGE_SIZE = 20;
  const [waCustomer, setWaCustomer] = useState<Customer | null>(null);
  const [historyCustomer, setHistoryCustomer] = useState<Customer | null>(null);

  const getAutoSegment = (orderCount: number, totalSpent: number, totalQty: number): CustomerSegment => {
    if (totalQty >= 15 || totalSpent >= 1500000) return 'MAYORISTA';
    if (totalSpent >= 800000 || orderCount >= 3) return 'VIP';
    if (orderCount >= 2) return 'FRECUENTE';
    return 'NUEVO';
  };
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  const handleCreateCustomer = (andInvoice: boolean) => {
    if (!name.trim()) return;
    setDupError(null);
    const res = addCustomer({
      name,
      type: 'NATURAL',
      segment: 'NUEVO',
      phone,
      email,
      address,
      notes,
    });
    if (!res.ok || !res.customer) {
      setDupError(res.error || 'Cliente duplicado.');
      return;
    }
    setName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setNotes('');
    setShowForm(false);
    if (andInvoice && onGenerateInvoice) {
      onGenerateInvoice(res.customer.id);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleCreateCustomer(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Directorio de Clientes
          </h2>
          <p className="text-xs text-zinc-500">
            Historial de compras, clasificación automática y búsqueda por teléfono
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              placeholder="Buscar por nombre o teléfono..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCustPage(1);
              }}
              className="w-40 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none sm:w-48"
            />
          </div>
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Plus className="h-3.5 w-3.5" /> Nuevo Cliente
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 gap-3 rounded-xl border p-4 sm:grid-cols-3"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
        >
          <input
            required
            placeholder="Nombre o Empresa"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            placeholder="Teléfono / WhatsApp"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            placeholder="Correo electrónico"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            placeholder="Dirección"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <input
            placeholder="Notas de diseño / preferencias"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 rounded-lg bg-[#22C55E] px-3 py-2 text-xs font-semibold text-zinc-950"
            >
              Guardar Cliente
            </button>
            {onGenerateInvoice && (
              <button
                type="button"
                onClick={() => handleCreateCustomer(true)}
                className="flex-1 rounded-lg bg-violet-600 px-3 py-2 text-xs font-semibold text-white hover:bg-violet-500"
              >
                Guardar y Facturar
              </button>
            )}
          </div>
          {dupError && (
            <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300 sm:col-span-3">
              {dupError}
            </p>
          )}
        </form>
      )}

      {(() => {
        const filteredCustomers = customers.filter(
          (c) =>
            !searchTerm.trim() ||
            c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            c.phone.toLowerCase().includes(searchTerm.toLowerCase())
        );
        const totalCustPages = Math.max(1, Math.ceil(filteredCustomers.length / CUST_PAGE_SIZE));
        const safeCustPage = Math.min(custPage, totalCustPages);
        const paginatedCustomers = filteredCustomers.slice(
          (safeCustPage - 1) * CUST_PAGE_SIZE,
          safeCustPage * CUST_PAGE_SIZE
        );
        return (
          <>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {paginatedCustomers.map((c) => {
          const custOrders = orders.filter((o) => o.customer_id === c.id && o.status !== 'CANCELADO');
          const totalSpent = custOrders.reduce((s, o) => s + o.total_amount, 0);
          const totalQty = custOrders.reduce(
            (s, o) => s + o.items.reduce((a, it) => a + it.quantity, 0),
            0
          );
          const autoSegment = getAutoSegment(custOrders.length, totalSpent, totalQty);

          return (
            <div
              key={c.id}
              className="rounded-xl border p-4 space-y-3"
              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">{c.name}</h3>
                    <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-blue-300">
                      {autoSegment}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-zinc-400">
                    {c.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3 w-3" /> {c.phone}
                      </span>
                    )}
                    {c.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3 w-3" /> {c.email}
                      </span>
                    )}
                  </div>
                  {c.address && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-zinc-500">
                      <MapPin className="h-3 w-3" /> {c.address}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-300">
                    <ShoppingBag className="h-3 w-3" /> {custOrders.length} pedidos
                  </span>
                  <p className="mt-1 text-xs font-bold text-[#22C55E]">
                    {formatMoney(totalSpent, settings.currency, settings.exchangeRateCopPerUsd)}
                  </p>
                  <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                    <button
                      onClick={() => setHistoryCustomer(c)}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                    >
                      <History className="h-3 w-3" /> Historial
                    </button>
                    {onGenerateInvoice && (
                      <button
                        onClick={() => onGenerateInvoice(c.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/10 px-2 py-1 text-[11px] font-medium text-violet-300 hover:bg-violet-500/20"
                      >
                        <Receipt className="h-3 w-3" /> Generar Factura
                      </button>
                    )}
                    <button
                      onClick={() => setWaCustomer(c)}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-[#22C55E] hover:bg-emerald-500/20"
                    >
                      <MessageCircle className="h-3 w-3" /> WhatsApp
                    </button>
                  </div>
                </div>
              </div>
              {c.notes && (
                <p className="rounded-lg bg-[#0D0E12]/70 px-3 py-2 text-[11px] text-zinc-400">
                  {c.notes}
                </p>
              )}
            </div>
          );
        })}
            </div>
            {filteredCustomers.length > CUST_PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-[#16181D] px-4 py-2.5 text-[11px] text-zinc-400">
                <span>
                  Mostrando {(safeCustPage - 1) * CUST_PAGE_SIZE + 1}–
                  {Math.min(safeCustPage * CUST_PAGE_SIZE, filteredCustomers.length)} de{' '}
                  <strong className="text-zinc-200">{filteredCustomers.length}</strong> cliente(s)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeCustPage <= 1}
                    onClick={() => setCustPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <span className="text-zinc-300">
                    Página {safeCustPage} / {totalCustPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeCustPage >= totalCustPages}
                    onClick={() => setCustPage((p) => Math.min(totalCustPages, p + 1))}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </>
        );
      })()}

      {waCustomer && (
        <WhatsAppModal
          recipientName={waCustomer.name}
          recipientPhone={waCustomer.phone}
          templates={getCustomerDirectTemplates(waCustomer, settings.businessName)}
          onClose={() => setWaCustomer(null)}
        />
      )}

      {historyCustomer && (() => {
        const custOrders = orders.filter((o) => o.customer_id === historyCustomer.id);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-lg rounded-xl border border-zinc-800 bg-[#16181D] p-5 text-xs text-zinc-100">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                <h3 className="text-sm font-semibold">
                  Historial de Pedidos · {historyCustomer.name}
                </h3>
                <button
                  onClick={() => setHistoryCustomer(null)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
                {custOrders.length === 0 ? (
                  <p className="py-4 text-center text-zinc-500">Sin pedidos registrados aún.</p>
                ) : (
                  custOrders.map((o) => (
                    <div
                      key={o.id}
                      className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2"
                    >
                      <div>
                        <p className="font-semibold text-zinc-100">{o.folio}</p>
                        <p className="text-[11px] text-zinc-400">
                          {formatDateShort(o.created_at)} · {o.status}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-[#22C55E]">
                          {formatMoney(o.total_amount, settings.currency, settings.exchangeRateCopPerUsd)}
                        </p>
                        <p className="text-[10px] text-zinc-400">
                          Saldo:{' '}
                          {formatMoney(
                            Math.max(0, o.total_amount - o.paid_amount),
                            settings.currency,
                            settings.exchangeRateCopPerUsd
                          )}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  Printer,
  Trash2,
  CheckCircle2,
  Clock,
  DollarSign,
  FileText,
  Receipt,
  MessageCircle,
  Bookmark,
  RotateCcw,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type {
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  SalesChannel,
} from '../../types/erp';
import { formatDateShort, formatMoney, getLocalDateIso } from '../../utils/format';
import { WhatsAppModal } from '../common/WhatsAppModal';
import { DecimalInputControl } from '../common/DecimalInputControl';
import {
  getCustomerOrderTemplates,
  getDefaultTemplateIdForOrderStatus,
} from '../../utils/whatsapp';

const STATUS_LABELS: Record<OrderStatus, { label: string; cls: string }> = {
  COTIZACION: { label: 'Cotización', cls: 'bg-zinc-700/40 text-zinc-300' },
  PENDIENTE_DISENO: { label: 'Pendiente diseño', cls: 'bg-amber-500/15 text-amber-400' },
  DISENO_APROBADO: { label: 'Diseño aprobado', cls: 'bg-sky-500/15 text-sky-300' },
  EN_GRABADO: { label: 'En grabado', cls: 'bg-violet-500/15 text-violet-300' },
  CONTROL_CALIDAD: { label: 'Control calidad', cls: 'bg-pink-500/15 text-pink-300' },
  LISTO_ENTREGA: { label: 'Listo entrega', cls: 'bg-blue-500/15 text-blue-300' },
  ENTREGADO: { label: 'Entregado', cls: 'bg-emerald-500/15 text-emerald-400' },
  CANCELADO: { label: 'Cancelado', cls: 'bg-red-500/15 text-red-400' },
};

interface VentasViewProps {
  initialCustomerId?: string | null;
  initialOrderStatus?: 'COTIZACION' | 'PENDIENTE_DISENO' | null;
  onClearInitialCustomer?: () => void;
}

export const VentasView: React.FC<VentasViewProps> = ({
  initialCustomerId,
  initialOrderStatus,
  onClearInitialCustomer,
}) => {
  const {
    orders,
    customers,
    products,
    categories,
    engravingServices,
    campaigns,
    accounts,
    settings,
    createOrder,
    updateOrderStatus,
    addOrderPayment,
    convertQuoteToOrder,
    cancelOrder,
    recordOrderReturnOrWarranty,
    addCustomer,
    addProduct,
  } = useStore();

  const [tab, setTab] = useState<'lista' | 'pos'>(
    initialCustomerId || initialOrderStatus ? 'pos' : 'lista'
  );
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderPage, setOrderPage] = useState(1);
  const ORDER_PAGE_SIZE = 20;
  const [ticketOrder, setTicketOrder] = useState<Order | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [docMode, setDocMode] = useState<'FACTURA' | 'COTIZACION'>('FACTURA');
  const [includeIva, setIncludeIva] = useState<boolean>(false);
  const [waOrder, setWaOrder] = useState<Order | null>(null);

  // Quick inline creation (preserves cart draft)
  const [showQuickCust, setShowQuickCust] = useState(false);
  const [qCustName, setQCustName] = useState('');
  const [qCustPhone, setQCustPhone] = useState('');
  const [qCustError, setQCustError] = useState<string | null>(null);
  const [showQuickProd, setShowQuickProd] = useState(false);

  // Cancel modal state
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [cancelReason, setCancelReason] = useState('Cancelado por el cliente');
  const [cancelInvMode, setCancelInvMode] = useState<'RESTOCK' | 'WASTE'>('RESTOCK');
  const [cancelRefund, setCancelRefund] = useState(true);
  const [cancelRefundAmount, setCancelRefundAmount] = useState(0);

  // Payment / Partial Abono modal state
  const [payTarget, setPayTarget] = useState<Order | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payAccountId, setPayAccountId] = useState(accounts[1]?.id || accounts[0]?.id || 'acc-banco');

  // Partial Return / Warranty modal state
  const [retTarget, setRetTarget] = useState<Order | null>(null);
  const [retType, setRetType] = useState<'DEVOLUCION_PARCIAL' | 'GARANTIA'>('DEVOLUCION_PARCIAL');
  const [retAmount, setRetAmount] = useState(0);
  const [retAccountId, setRetAccountId] = useState(accounts[1]?.id || accounts[0]?.id || 'acc-banco');
  const [retProdId, setRetProdId] = useState('');
  const [retColor, setRetColor] = useState('');
  const [retQty, setRetQty] = useState(1);
  const [retRestock, setRetRestock] = useState(false);
  const [retReason, setRetReason] = useState('Garantía o ajuste acordado con cliente');
  const [retError, setRetError] = useState<string | null>(null);

  // Double-click guard + Uncontrolled date ref (never overwritten by re-renders)
  const submittingRef = useRef(false);
  const deliveryDateRef = useRef<HTMLInputElement | null>(null);
  const [qProdSku, setQProdSku] = useState('');
  const [qProdName, setQProdName] = useState('');
  const [qProdCost, setQProdCost] = useState(28000);
  const [qProdPrice, setQProdPrice] = useState(68000);
  const [qProdStock, setQProdStock] = useState(10);
  const [campaignId, setCampaignId] = useState('');

  const prodProgress: Record<OrderStatus, number> = {
    COTIZACION: 10,
    PENDIENTE_DISENO: 25,
    DISENO_APROBADO: 45,
    EN_GRABADO: 65,
    CONTROL_CALIDAD: 85,
    LISTO_ENTREGA: 95,
    ENTREGADO: 100,
    CANCELADO: 0,
  };

  // POS State
  const [customerId, setCustomerId] = useState(initialCustomerId || customers[0]?.id || '');

  useEffect(() => {
    if (initialCustomerId || initialOrderStatus) {
      if (initialCustomerId) setCustomerId(initialCustomerId);
      if (initialOrderStatus) setInitialStatus(initialOrderStatus);
      setTab('pos');
      onClearInitialCustomer?.();
    }
  }, [initialCustomerId, initialOrderStatus, onClearInitialCustomer]);
  const POS_DRAFT_KEY = 'insignia_erp_pos_draft_v1';
  const POS_DRAFTS_LIST_KEY = 'insignia_erp_pos_drafts_list_v1';

  interface SavedPosDraft {
    id: string;
    savedAt: string;
    label: string;
    customerId: string;
    channel: SalesChannel;
    paymentMethod: PaymentMethod;
    initialStatus: OrderStatus;
    discountAmount: number;
    deliveryDate: string;
    paidAmount: number;
    cart: Omit<OrderItem, 'id' | 'order_id'>[];
  }

  const loadDraft = () => {
    try {
      const raw = localStorage.getItem(POS_DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };
  const loadSavedDrafts = (): SavedPosDraft[] => {
    try {
      const raw = localStorage.getItem(POS_DRAFTS_LIST_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  };
  const initialDraft = loadDraft();

  const [savedDrafts, setSavedDrafts] = useState<SavedPosDraft[]>(() => loadSavedDrafts());
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [draftUpdatedAt, setDraftUpdatedAt] = useState<string>(
    () => initialDraft?.updatedAt || ''
  );

  const [channel, setChannel] = useState<SalesChannel>(initialDraft?.channel || 'WHATSAPP');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    initialDraft?.paymentMethod || 'TRANSFERENCIA'
  );
  const [initialStatus, setInitialStatus] = useState<OrderStatus>(
    initialOrderStatus || initialDraft?.initialStatus || 'PENDIENTE_DISENO'
  );
  const [discountAmount, setDiscountAmount] = useState<number>(initialDraft?.discountAmount || 0);
  const [deliveryDate, setDeliveryDate] = useState<string>(
    () => initialDraft?.deliveryDate || getLocalDateIso(3)
  );
  const [paidAmount, setPaidAmount] = useState<number>(initialDraft?.paidAmount || 0);
  const [posError, setPosError] = useState<string | null>(null);
  const [cart, setCart] = useState<Omit<OrderItem, 'id' | 'order_id'>[]>(
    () => initialDraft?.cart || []
  );

  // Persistir borrador automáticamente
  useEffect(() => {
    try {
      if (cart.length === 0) {
        localStorage.removeItem(POS_DRAFT_KEY);
        setDraftUpdatedAt('');
        return;
      }
      const nowIso = new Date().toISOString();
      setDraftUpdatedAt(nowIso);
      localStorage.setItem(
        POS_DRAFT_KEY,
        JSON.stringify({
          customerId,
          channel,
          paymentMethod,
          initialStatus,
          discountAmount,
          deliveryDate,
          paidAmount,
          cart,
          updatedAt: nowIso,
        })
      );
    } catch {
      // Ignore
    }
  }, [customerId, channel, paymentMethod, initialStatus, discountAmount, deliveryDate, paidAmount, cart]);

  const persistSavedDrafts = (next: SavedPosDraft[]) => {
    setSavedDrafts(next);
    try {
      localStorage.setItem(POS_DRAFTS_LIST_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  };

  const handleSaveNamedDraft = () => {
    if (cart.length === 0) return;
    const cust = customers.find((c) => c.id === customerId);
    const currentDateVal = deliveryDateRef.current?.value || deliveryDate;
    const newDraft: SavedPosDraft = {
      id: `draft-${Date.now()}`,
      savedAt: new Date().toISOString(),
      label: cust?.name || `Borrador ${savedDrafts.length + 1}`,
      customerId,
      channel,
      paymentMethod,
      initialStatus,
      discountAmount,
      deliveryDate: currentDateVal,
      paidAmount,
      cart,
    };
    persistSavedDrafts([newDraft, ...savedDrafts]);
    setCart([]);
    setPaidAmount(0);
    setDiscountAmount(0);
    setPosError(null);
    localStorage.removeItem(POS_DRAFT_KEY);
    setDraftNotice(`Borrador "${newDraft.label}" guardado. Puedes recuperarlo en cualquier momento.`);
    setTimeout(() => setDraftNotice(null), 4000);
  };

  const handleRestoreDraft = (draft: SavedPosDraft) => {
    if (draft.customerId) setCustomerId(draft.customerId);
    setChannel(draft.channel);
    setPaymentMethod(draft.paymentMethod);
    setInitialStatus(draft.initialStatus);
    setDiscountAmount(draft.discountAmount);
    setDeliveryDate(draft.deliveryDate);
    if (deliveryDateRef.current) {
      deliveryDateRef.current.value = draft.deliveryDate;
    }
    setPaidAmount(draft.paidAmount);
    setCart(draft.cart);
    setPosError(null);
    persistSavedDrafts(savedDrafts.filter((d) => d.id !== draft.id));
    setTab('pos');
    setDraftNotice(`Borrador "${draft.label}" recuperado en el POS.`);
    setTimeout(() => setDraftNotice(null), 4000);
  };

  const handleDiscardActiveDraft = () => {
    setCart([]);
    setPaidAmount(0);
    setDiscountAmount(0);
    setPosError(null);
    localStorage.removeItem(POS_DRAFT_KEY);
  };

  // Item builder
  const [selProdId, setSelProdId] = useState(products[0]?.id || '');
  const [selSrvId, setSelSrvId] = useState(engravingServices[0]?.id || '');
  const [selColor, setSelColor] = useState('');
  const [qty, setQty] = useState(1);
  const [engravingText, setEngravingText] = useState('');
  const [designFile, setDesignFile] = useState('');
  const [itemNotes, setItemNotes] = useState('');

  const effectiveSelProdId = products.some((p) => p.id === selProdId)
    ? selProdId
    : products[0]?.id || '';
  const effectiveSelSrvId = engravingServices.some((s) => s.id === selSrvId)
    ? selSrvId
    : engravingServices[0]?.id || '';
  const selectedProd = products.find((p) => p.id === effectiveSelProdId);

  // Auto-seleccionar color cuando solo existe una variante (o solo una con stock)
  const effectiveSelColor = (() => {
    if (!selectedProd?.colorVariants || selectedProd.colorVariants.length === 0) return '';
    if (selectedProd.colorVariants.length === 1) return selectedProd.colorVariants[0].color;
    const positiveVariants = selectedProd.colorVariants.filter((cv) => cv.quantity > 0);
    if (positiveVariants.length === 1) return positiveVariants[0].color;
    return selectedProd.colorVariants.some((cv) => cv.color === selColor) ? selColor : '';
  })();

  const addToCart = () => {
    setPosError(null);
    // Sincronizar fecha real del DOM antes de re-renderizar
    const domDate = deliveryDateRef.current?.value;
    if (domDate && domDate !== deliveryDate) {
      setDeliveryDate(domDate);
    }
    const prod = products.find((p) => p.id === effectiveSelProdId);
    const srv = engravingServices.find((s) => s.id === effectiveSelSrvId);
    if (!prod || !srv || qty <= 0) return;

    const hasVariants = Boolean(prod.colorVariants && prod.colorVariants.length > 0);
    if (hasVariants && !effectiveSelColor) {
      setPosError(`Selecciona un color específico para "${prod.name}" antes de agregarlo.`);
      return;
    }

    const alreadyInCartTotal = cart
      .filter((c) => c.product_id === prod.id)
      .reduce((s, c) => s + c.quantity, 0);

    if (alreadyInCartTotal + qty > prod.stock_current) {
      setPosError(
        `Stock insuficiente para "${prod.name}". Disponible: ${prod.stock_current}${
          alreadyInCartTotal > 0 ? ` (ya tienes ${alreadyInCartTotal} en el pedido)` : ''
        }.`
      );
      return;
    }

    if (hasVariants && effectiveSelColor) {
      const cv = prod.colorVariants!.find((v) => v.color === effectiveSelColor);
      const alreadyInCartColor = cart
        .filter((c) => c.product_id === prod.id && c.selected_color === effectiveSelColor)
        .reduce((s, c) => s + c.quantity, 0);
      if (!cv || alreadyInCartColor + qty > cv.quantity) {
        setPosError(
          `Stock insuficiente para "${prod.name}" en color ${effectiveSelColor}. Disponible: ${
            cv?.quantity ?? 0
          }${alreadyInCartColor > 0 ? ` (ya tienes ${alreadyInCartColor} en el pedido)` : ''}.`
        );
        return;
      }
    }

    const unit_price = prod.base_sale_price + srv.extra_price;
    setCart((prev) => [
      ...prev,
      {
        product_id: prod.id,
        engraving_service_id: srv.id,
        quantity: qty,
        unit_price,
        product_unit_price: prod.base_sale_price,
        engraving_unit_price: srv.extra_price,
        unit_cost: prod.cost_price,
        engraving_text: engravingText || 'Sin texto',
        selected_color: effectiveSelColor || undefined,
        design_file_ref: designFile,
        design_version: 'v1.0',
        notes: itemNotes,
      },
    ]);
    setEngravingText('');
    if (selectedProd?.colorVariants && selectedProd.colorVariants.length > 1) {
      setSelColor('');
    }
    setDesignFile('');
    setItemNotes('');
    setQty(1);
  };

  const effectiveCustomerId = customers.some((c) => c.id === customerId)
    ? customerId
    : customers[0]?.id || '';
  const cartSubtotal = cart.reduce((s, it) => s + it.unit_price * it.quantity, 0);
  const appliedDiscount = Math.min(cartSubtotal, Math.max(0, discountAmount));
  const cartTotal = Math.max(0, cartSubtotal - appliedDiscount);

  // Mantener pago recibido dentro del total actual cuando cambia el carrito o descuento
  useEffect(() => {
    if (paidAmount > cartTotal) {
      setPaidAmount(cartTotal);
    }
  }, [cartTotal, paidAmount]);

  const handleCreateOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setPosError(null);
    if (cart.length === 0 || !effectiveCustomerId) {
      setPosError(
        !effectiveCustomerId
          ? 'Selecciona o crea un cliente antes de confirmar el pedido.'
          : 'Agrega al menos un producto al pedido.'
      );
      return;
    }

    submittingRef.current = true;
    setTimeout(() => {
      submittingRef.current = false;
    }, 1500);

    const finalDeliveryDate = deliveryDateRef.current?.value || deliveryDate;
    const res = createOrder({
      customer_id: effectiveCustomerId,
      status: initialStatus,
      channel,
      campaign_id: campaignId || undefined,
      payment_method: paymentMethod,
      discount_amount: appliedDiscount,
      surcharge_amount: 0,
      total_amount: cartTotal,
      paid_amount: Math.min(cartTotal, Math.max(0, paidAmount)),
      delivery_date: finalDeliveryDate || undefined,
      client_approved: initialStatus !== 'PENDIENTE_DISENO' && initialStatus !== 'COTIZACION',
      design_minutes: 0,
      production_minutes: 0,
      items: cart.map((c, i) => ({ ...c, id: `tmp-${i}`, order_id: '' })),
    });
    if (!res.ok || !res.order) {
      submittingRef.current = false;
      setPosError(res.error || 'No se pudo crear el pedido');
      return;
    }
    setCart([]);
    setPaidAmount(0);
    setDiscountAmount(0);
    setCampaignId('');
    localStorage.removeItem(POS_DRAFT_KEY);
    setTab('lista');
    setDocMode(res.order.status === 'COTIZACION' ? 'COTIZACION' : 'FACTURA');
    setInvoiceOrder(res.order);
  };

  const filteredOrders = orders.filter((o) => {
    if (filterStatus !== 'ALL' && o.status !== filterStatus) return false;
    const q = orderSearch.trim().toLowerCase();
    if (!q) return true;
    const cust = customers.find((c) => c.id === o.customer_id);
    return (
      o.folio.toLowerCase().includes(q) ||
      (cust?.name || '').toLowerCase().includes(q) ||
      o.items.some((it) => (it.engraving_text || '').toLowerCase().includes(q))
    );
  });
  const totalOrderPages = Math.max(1, Math.ceil(filteredOrders.length / ORDER_PAGE_SIZE));
  const safeOrderPage = Math.min(orderPage, totalOrderPages);
  const paginatedOrders = filteredOrders.slice(
    (safeOrderPage - 1) * ORDER_PAGE_SIZE,
    safeOrderPage * ORDER_PAGE_SIZE
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>
            Ventas y Pedidos (POS / Taller)
          </h2>
          <p className="text-xs text-zinc-500">
            Control de órdenes, anticipos, estados de grabado y tickets
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab('lista')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
              tab === 'lista'
                ? 'bg-[#3B1D22] text-[#F87171]'
                : 'border border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Órdenes ({orders.length})
          </button>
          <button
            onClick={() => setTab('pos')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
          >
            <Plus className="h-3.5 w-3.5" />
            Nueva Venta / Pedido
          </button>
        </div>
      </div>

      {/* Drafts Notification & Recovery Panel */}
      {draftNotice && (
        <div className="no-print rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-300">
          {draftNotice}
        </div>
      )}

      {((tab === 'lista' && cart.length > 0) || savedDrafts.length > 0) && (
        <div
          className="no-print space-y-2 rounded-xl border border-violet-500/30 bg-violet-500/5 p-3.5 text-xs"
        >
          <p className="flex items-center gap-1.5 font-semibold text-violet-300">
            <Bookmark className="h-3.5 w-3.5" /> Borradores de Ventas Recuperables (
            {savedDrafts.length + (tab === 'lista' && cart.length > 0 ? 1 : 0)})
          </p>
          {tab === 'lista' && cart.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-violet-500/20 bg-[#0D0E12]/70 px-3 py-2">
              <div>
                <span className="font-semibold text-zinc-100">
                  Borrador en curso ·{' '}
                  {customers.find((c) => c.id === customerId)?.name || 'Sin cliente'}
                </span>
                <span className="ml-2 text-zinc-400">
                  {cart.reduce((s, c) => s + c.quantity, 0)} uds ·{' '}
                  {formatMoney(cartTotal, settings.currency, settings.exchangeRateCopPerUsd)}
                  {draftUpdatedAt ? ` · Guardado ${formatDateShort(draftUpdatedAt)}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab('pos')}
                  className="inline-flex items-center gap-1 rounded-md bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-500"
                >
                  <RotateCcw className="h-3 w-3" /> Continuar borrador
                </button>
                <button
                  type="button"
                  onClick={handleDiscardActiveDraft}
                  className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-400 hover:text-red-400"
                >
                  Descartar
                </button>
              </div>
            </div>
          )}
          {savedDrafts.map((d) => {
            const dTotal = Math.max(
              0,
              d.cart.reduce((s, it) => s + it.unit_price * it.quantity, 0) - d.discountAmount
            );
            return (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-[#0D0E12]/70 px-3 py-2"
              >
                <div>
                  <span className="font-semibold text-zinc-100">{d.label}</span>
                  <span className="ml-2 text-zinc-400">
                    {d.cart.reduce((s, c) => s + c.quantity, 0)} uds ·{' '}
                    {formatMoney(dTotal, settings.currency, settings.exchangeRateCopPerUsd)} ·
                    Entrega: {d.deliveryDate} · {formatDateShort(d.savedAt)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRestoreDraft(d)}
                    className="inline-flex items-center gap-1 rounded-md bg-violet-600/20 px-2.5 py-1 text-[11px] font-semibold text-violet-300 hover:bg-violet-600/30"
                  >
                    <RotateCcw className="h-3 w-3" /> Recuperar
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      persistSavedDrafts(savedDrafts.filter((x) => x.id !== d.id))
                    }
                    className="text-zinc-500 hover:text-red-400"
                    title="Eliminar borrador"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'pos' ? (
        <form
          onSubmit={handleCreateOrder}
          className="no-print grid grid-cols-1 gap-5 lg:grid-cols-12"
        >
          {/* Left: Product + Engraving builder */}
          <div
            className="space-y-4 rounded-xl border p-5 lg:col-span-7"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                1. Agregar Producto y Personalización
              </h3>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={handleSaveNamedDraft}
                  className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-600/15 px-2.5 py-1 text-[11px] font-semibold text-violet-300 hover:bg-violet-600/25"
                >
                  <Bookmark className="h-3 w-3" /> Guardar borrador
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs text-zinc-400">Producto / Blanco</label>
                  <button
                    type="button"
                    onClick={() => setShowQuickProd((v) => !v)}
                    className="text-[11px] font-medium text-violet-400 hover:underline"
                  >
                    + Crear producto
                  </button>
                </div>
                <select
                  value={effectiveSelProdId}
                  onChange={(e) => {
                    setSelProdId(e.target.value);
                    setSelColor('');
                    setPosError(null);
                  }}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                >
                  {products.length === 0 && <option value="">Sin productos (crea uno arriba)</option>}
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.stock_current} disp.) —{' '}
                      {formatMoney(p.base_sale_price, settings.currency, settings.exchangeRateCopPerUsd)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">
                  Grabado (Básico incluido $0 / Recargos)
                </label>
                <select
                  value={effectiveSelSrvId}
                  onChange={(e) => setSelSrvId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                >
                  {engravingServices.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (
                      {s.extra_price === 0
                        ? 'Incluido $0'
                        : `+${formatMoney(s.extra_price, settings.currency, settings.exchangeRateCopPerUsd)}`}
                      )
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {showQuickProd && (
              <div className="space-y-3 rounded-lg border border-violet-500/30 bg-[#0D0E12] p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    placeholder="SKU"
                    value={qProdSku}
                    onChange={(e) => setQProdSku(e.target.value)}
                    className="rounded border border-zinc-800 bg-[#16181D] px-2.5 py-2 text-xs text-zinc-100"
                  />
                  <input
                    placeholder="Nombre producto"
                    value={qProdName}
                    onChange={(e) => setQProdName(e.target.value)}
                    className="rounded border border-zinc-800 bg-[#16181D] px-2.5 py-2 text-xs text-zinc-100"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <DecimalInputControl
                    label="Costo"
                    value={qProdCost}
                    onChange={setQProdCost}
                    min={0}
                    step={500}
                    sliderMax={200000}
                    prefix="$"
                    suffix="COP"
                  />
                  <DecimalInputControl
                    label="Precio Venta"
                    value={qProdPrice}
                    onChange={setQProdPrice}
                    min={0}
                    step={1000}
                    sliderMax={300000}
                    prefix="$"
                    suffix="COP"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      if (!qProdSku || !qProdName) return;
                      const created = addProduct({
                        sku: qProdSku.toUpperCase(),
                        name: qProdName,
                        category_id: categories[0]?.id || 'cat-termos-20',
                        cost_price: qProdCost,
                        base_sale_price: qProdPrice,
                        stock_current: qProdStock,
                        stock_reserved: 0,
                        stock_min: 5,
                        attributes: {},
                      });
                      setSelProdId(created.id);
                      setQProdSku('');
                      setQProdName('');
                      setQProdStock(10);
                      setShowQuickProd(false);
                    }}
                    className="rounded bg-[#22C55E] px-4 py-1.5 text-xs font-semibold text-zinc-950"
                  >
                    Guardar Producto
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Cantidad</label>
                <input
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Texto a grabar</label>
                <input
                  type="text"
                  placeholder="Ej. Juan Pérez / Logo"
                  value={engravingText}
                  onChange={(e) => setEngravingText(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                />
              </div>
              {(() => {
                if (selectedProd?.colorVariants && selectedProd.colorVariants.length > 0) {
                  const isSingleAuto =
                    selectedProd.colorVariants.length === 1 ||
                    selectedProd.colorVariants.filter((cv) => cv.quantity > 0).length === 1;
                  return (
                    <div>
                      <label className="mb-1 block text-xs text-zinc-400">
                        Color del termo{' '}
                        <span className="text-[10px] text-amber-400">
                          {isSingleAuto ? '(Auto)' : '(Obligatorio)'}
                        </span>
                      </label>
                      <select
                        value={effectiveSelColor}
                        onChange={(e) => {
                          setSelColor(e.target.value);
                          setPosError(null);
                        }}
                        className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                      >
                        {!isSingleAuto && (
                          <option value="">Selecciona un color...</option>
                        )}
                        {selectedProd.colorVariants.map((cv) => (
                          <option key={cv.color} value={cv.color} disabled={cv.quantity <= 0}>
                            {cv.color} ({cv.quantity} disp.)
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                }
                return (
                  <div>
                    <label className="mb-1 block text-xs text-zinc-400">Archivo diseño (SVG/DXF)</label>
                    <input
                      type="text"
                      placeholder="Ej. logo_cliente.svg"
                      value={designFile}
                      onChange={(e) => setDesignFile(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                    />
                  </div>
                );
              })()}
            </div>

            <div className="flex items-end gap-3">
              <div className="flex-1">
                <label className="mb-1 block text-xs text-zinc-400">Notas de taller</label>
                <input
                  type="text"
                  placeholder="Tipografía, posición, empaque..."
                  value={itemNotes}
                  onChange={(e) => setItemNotes(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                />
              </div>
              <button
                type="button"
                onClick={addToCart}
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                + Agregar al pedido
              </button>
            </div>

            {posError && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {posError}
              </div>
            )}

            {/* Cart Table */}
            <div className="mt-4 space-y-2 border-t border-zinc-800 pt-3">
              {cart.length === 0 ? (
                <p className="text-xs text-zinc-500">No hay partidas agregadas aún.</p>
              ) : (
                cart.map((it, idx) => {
                  const p = products.find((x) => x.id === it.product_id);
                  const s = engravingServices.find((x) => x.id === it.engraving_service_id);
                  return (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-lg border border-zinc-800 bg-[#0D0E12]/60 px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-medium text-zinc-100">
                          {it.quantity}x {p?.name}
                          {it.selected_color && (
                            <span className="ml-1.5 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-200">
                              {it.selected_color}
                            </span>
                          )}{' '}
                          · <span className="text-violet-400">{s?.name}</span>
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          Texto: "{it.engraving_text}" {it.design_file_ref && `· Archivo: ${it.design_file_ref}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <span className="block font-semibold text-zinc-100">
                            {formatMoney(it.unit_price * it.quantity, settings.currency, settings.exchangeRateCopPerUsd)}
                          </span>
                          <span className="text-[10px] text-zinc-500">
                            {it.quantity} ×{' '}
                            {formatMoney(it.unit_price, settings.currency, settings.exchangeRateCopPerUsd)}
                            {s && s.extra_price > 0
                              ? ` (incl. +${formatMoney(s.extra_price, settings.currency, settings.exchangeRateCopPerUsd)} grab.)`
                              : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-zinc-500 hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Customer & Payment */}
          <div
            className="space-y-4 rounded-xl border p-5 lg:col-span-5"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
              2. Cliente y Cobro
            </h3>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs text-zinc-400">Cliente</label>
                <button
                  type="button"
                  onClick={() => setShowQuickCust((v) => !v)}
                  className="text-[11px] font-medium text-violet-400 hover:underline"
                >
                  + Crear cliente
                </button>
              </div>
              <select
                value={effectiveCustomerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
              >
                {customers.length === 0 && <option value="">Sin clientes (crea uno arriba)</option>}
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {showQuickCust && (
              <div className="grid grid-cols-1 gap-2 rounded-lg border border-violet-500/30 bg-[#0D0E12] p-3 sm:grid-cols-3">
                <input
                  placeholder="Nombre cliente"
                  value={qCustName}
                  onChange={(e) => setQCustName(e.target.value)}
                  className="rounded border border-zinc-800 bg-[#16181D] px-2 py-1.5 text-xs text-zinc-100"
                />
                <input
                  placeholder="Teléfono / WhatsApp"
                  value={qCustPhone}
                  onChange={(e) => setQCustPhone(e.target.value)}
                  className="rounded border border-zinc-800 bg-[#16181D] px-2 py-1.5 text-xs text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!qCustName.trim()) return;
                    setQCustError(null);
                    const res = addCustomer({
                      name: qCustName.trim(),
                      type: 'NATURAL',
                      segment: 'NUEVO',
                      phone: qCustPhone.trim(),
                      email: '',
                      address: '',
                      notes: '',
                    });
                    if (!res.ok || !res.customer) {
                      setQCustError(res.error || 'Cliente duplicado');
                      return;
                    }
                    setCustomerId(res.customer.id);
                    setQCustName('');
                    setQCustPhone('');
                    setShowQuickCust(false);
                  }}
                  className="rounded bg-[#22C55E] px-2 py-1.5 text-xs font-semibold text-zinc-950"
                >
                  Guardar
                </button>
                {qCustError && (
                  <p className="text-[11px] text-red-400 sm:col-span-3">{qCustError}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Canal comercial</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as SalesChannel)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="INSTAGRAM">Instagram</option>
                  <option value="TIKTOK">TikTok</option>
                  <option value="FACEBOOK">Facebook</option>
                  <option value="MOSTRADOR">Mostrador</option>
                  <option value="REFERIDO">Referido</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Fecha de entrega</label>
                <input
                  ref={deliveryDateRef}
                  type="date"
                  defaultValue={deliveryDate}
                  onChange={(e) => {
                    if (e.target.value) setDeliveryDate(e.target.value);
                  }}
                  onInput={(e) => {
                    const val = (e.target as HTMLInputElement).value;
                    if (val) setDeliveryDate(val);
                  }}
                  onBlur={(e) => {
                    if (e.target.value) setDeliveryDate(e.target.value);
                  }}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Método de pago</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="TRANSFERENCIA">Transferencia</option>
                  <option value="EFECTIVO">Efectivo</option>
                  <option value="TARJETA">Tarjeta</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Estado inicial</label>
                <select
                  value={initialStatus}
                  onChange={(e) => setInitialStatus(e.target.value as OrderStatus)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="COTIZACION">Cotización (Reserva)</option>
                  <option value="PENDIENTE_DISENO">Pendiente diseño</option>
                  <option value="DISENO_APROBADO">Diseño aprobado</option>
                  <option value="EN_GRABADO">En grabado</option>
                  <option value="ENTREGADO">Entregado</option>
                </select>
              </div>
            </div>

            <div className="space-y-3">
              <DecimalInputControl
                label="Descuento"
                value={discountAmount}
                onChange={setDiscountAmount}
                min={0}
                step={1000}
                sliderMax={Math.max(50000, cartSubtotal)}
                prefix="$"
                suffix="COP"
              />
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Campaña (opcional)</label>
                <select
                  value={campaignId}
                  onChange={(e) => setCampaignId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-xs text-zinc-100"
                >
                  <option value="">Orgánica / Sin campaña</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.channel})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-800 bg-[#0D0E12]/60 px-3 py-2 text-[11px] text-zinc-400">
              Anticipo sugerido ({settings.defaultDepositPercent}%):{' '}
              <strong className="text-zinc-200">
                {formatMoney(
                  Math.round((cartTotal * settings.defaultDepositPercent) / 100),
                  settings.currency,
                  settings.exchangeRateCopPerUsd
                )}
              </strong>
            </div>

            {posError && (
              <p className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {posError}
              </p>
            )}

            <div className="space-y-2">
              <DecimalInputControl
                label="Anticipo / Pago recibido"
                value={paidAmount}
                onChange={(v) => setPaidAmount(Math.min(cartTotal, Math.max(0, v)))}
                min={0}
                max={cartTotal > 0 ? cartTotal : undefined}
                step={5000}
                sliderMax={Math.max(100000, cartTotal)}
                prefix="$"
                suffix="COP"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPaidAmount(Math.round(cartTotal * 0.5))}
                  className="flex-1 rounded-lg border border-zinc-700 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  50%
                </button>
                <button
                  type="button"
                  onClick={() => setPaidAmount(cartTotal)}
                  className="flex-1 rounded-lg border border-zinc-700 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  100%
                </button>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-zinc-800 pt-3 text-xs">
              <div className="flex justify-between text-zinc-400">
                <span>Subtotal productos:</span>
                <span className="font-medium text-zinc-200">
                  {formatMoney(cartSubtotal, settings.currency, settings.exchangeRateCopPerUsd)}
                </span>
              </div>
              {appliedDiscount > 0 && (
                <div className="flex justify-between text-emerald-400">
                  <span>(-) Descuento:</span>
                  <span>
                    -{formatMoney(appliedDiscount, settings.currency, settings.exchangeRateCopPerUsd)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-zinc-300">
                <span>Total a cobrar:</span>
                <span className="text-base font-bold text-white">
                  {formatMoney(cartTotal, settings.currency, settings.exchangeRateCopPerUsd)}
                </span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Saldo pendiente:</span>
                <span className="font-semibold text-amber-400">
                  {formatMoney(
                    Math.max(0, cartTotal - paidAmount),
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={cart.length === 0}
              className="w-full rounded-lg bg-[#22C55E] py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-40"
            >
              Confirmar Pedido y Generar Factura
            </button>
          </div>
        </form>
      ) : (
        /* Orders List */
        <div className="no-print space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(['ALL', ...Object.keys(STATUS_LABELS)] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => {
                    setFilterStatus(st);
                    setOrderPage(1);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    filterStatus === st
                      ? 'bg-zinc-800 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {st === 'ALL' ? 'Todos' : STATUS_LABELS[st as OrderStatus].label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={orderSearch}
              onChange={(e) => {
                setOrderSearch(e.target.value);
                setOrderPage(1);
              }}
              placeholder="Buscar folio, cliente o texto..."
              className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-1.5 text-xs text-zinc-100 sm:w-56"
            />
          </div>

          <div
            className="overflow-x-auto rounded-xl border"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-subtle)' }}
          >
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Folio</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Fecha</th>
                  <th className="px-4 py-3">Estado Taller</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3">Saldo</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {paginatedOrders.map((ord) => {
                  const cust = customers.find((c) => c.id === ord.customer_id);
                  const balance = Math.max(0, ord.total_amount - ord.paid_amount);
                  return (
                    <tr key={ord.id} className="hover:bg-zinc-800/30">
                      <td className="px-4 py-3 font-semibold text-zinc-100">{ord.folio}</td>
                      <td className="px-4 py-3 text-zinc-300">{cust?.name || 'Mostrador'}</td>
                      <td className="px-4 py-3 text-zinc-400">
                        <div>{formatDateShort(ord.created_at)}</div>
                        {ord.delivery_date && (
                          <div className="text-[10px] text-zinc-500">
                            Entrega: {ord.delivery_date}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                          <select
                            value={ord.status}
                            disabled={ord.status === 'CANCELADO'}
                            onChange={(e) => {
                              const next = e.target.value as OrderStatus;
                              if (next === 'CANCELADO') {
                                setCancelTarget(ord);
                                setCancelRefund(ord.paid_amount > 0);
                                setCancelRefundAmount(ord.paid_amount);
                              } else {
                                updateOrderStatus(ord.id, next);
                              }
                            }}
                            className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                              STATUS_LABELS[ord.status].cls
                            } border border-transparent bg-transparent focus:border-zinc-700`}
                          >
                            {Object.entries(STATUS_LABELS).map(([k, v]) => (
                              <option key={k} value={k} className="bg-[#16181D] text-zinc-100">
                                {v.label}
                              </option>
                            ))}
                          </select>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <div className="h-1 w-16 overflow-hidden rounded-full bg-zinc-800">
                              <div
                                className="h-full rounded-full bg-violet-500"
                                style={{ width: `${prodProgress[ord.status]}%` }}
                              />
                            </div>
                            <span className="text-[10px] text-zinc-500">
                              {prodProgress[ord.status]}%
                            </span>
                          </div>
                      </td>
                      <td className="px-4 py-3 font-semibold text-zinc-100">
                        <div>
                          {formatMoney(
                            ord.total_amount,
                            settings.currency,
                            settings.exchangeRateCopPerUsd
                          )}
                        </div>
                        {ord.returns && ord.returns.length > 0 && (
                          <span className="mt-0.5 inline-block rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                            ↩ {ord.returns.length} dev./garantía
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {ord.status === 'CANCELADO' ? (
                          <span className="text-[11px] font-medium text-red-400">Anulado</span>
                        ) : balance > 0 ? (
                          <span className="inline-flex items-center gap-1 text-amber-400">
                            <Clock className="h-3 w-3" />
                            {formatMoney(
                              balance,
                              settings.currency,
                              settings.exchangeRateCopPerUsd
                            )}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#22C55E]">
                            <CheckCircle2 className="h-3 w-3" />
                            Pagado
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {ord.status === 'COTIZACION' && (
                            <button
                              onClick={() => convertQuoteToOrder(ord.id)}
                              className="rounded-md bg-blue-500/15 px-2 py-1 text-[11px] font-medium text-blue-300 hover:bg-blue-500/25"
                            >
                              Convertir a Pedido
                            </button>
                          )}
                          {balance > 0 &&
                            ord.status !== 'COTIZACION' &&
                            ord.status !== 'CANCELADO' && (
                              <button
                                onClick={() => {
                                  setPayTarget(ord);
                                  setPayAmount(balance);
                                }}
                                title="Registrar abono o liquidar saldo"
                                className="rounded-md bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-400 hover:bg-emerald-500/25"
                              >
                                <DollarSign className="inline h-3 w-3" /> Abonar / Liquidar
                              </button>
                            )}
                            {ord.status !== 'COTIZACION' && ord.status !== 'CANCELADO' && (
                              <button
                                onClick={() => {
                                  const firstIt = ord.items[0];
                                  setRetTarget(ord);
                                  setRetType('DEVOLUCION_PARCIAL');
                                  setRetAmount(Math.min(ord.paid_amount, firstIt?.unit_price || 0));
                                  setRetProdId(firstIt?.product_id || '');
                                  setRetColor(firstIt?.selected_color || '');
                                  setRetQty(1);
                                  setRetRestock(false);
                                  setRetError(null);
                                }}
                                title="Registrar devolución parcial o reposición por garantía"
                                className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/20"
                              >
                                <RotateCcw className="inline h-3 w-3" /> Dev./Garantía
                              </button>
                            )}
                          <button
                            onClick={() => {
                              setDocMode('COTIZACION');
                              setInvoiceOrder(ord);
                            }}
                            className="rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                          >
                            <FileText className="inline h-3 w-3" /> Cotización PDF
                          </button>
                          <button
                            onClick={() => {
                              setDocMode('FACTURA');
                              setInvoiceOrder(ord);
                            }}
                            className="rounded-md border border-violet-500/40 bg-violet-500/10 px-2 py-1 text-[11px] font-medium text-violet-300 hover:bg-violet-500/20"
                          >
                            <Receipt className="inline h-3 w-3" /> Factura
                          </button>
                          <button
                            onClick={() => setWaOrder(ord)}
                            className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-[#22C55E] hover:bg-emerald-500/20"
                          >
                            <MessageCircle className="inline h-3 w-3" /> WhatsApp
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filteredOrders.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 px-4 py-2.5 text-[11px] text-zinc-400">
                <span>
                  Mostrando {(safeOrderPage - 1) * ORDER_PAGE_SIZE + 1}–
                  {Math.min(safeOrderPage * ORDER_PAGE_SIZE, filteredOrders.length)} de{' '}
                  <strong className="text-zinc-200">{filteredOrders.length}</strong> pedido(s)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeOrderPage <= 1}
                    onClick={() => setOrderPage((p) => Math.max(1, p - 1))}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Anterior
                  </button>
                  <span className="text-zinc-300">
                    Página {safeOrderPage} / {totalOrderPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeOrderPage >= totalOrderPages}
                    onClick={() => setOrderPage((p) => Math.min(totalOrderPages, p + 1))}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Partial Return / Warranty Modal */}
      {retTarget && (() => {
        const retProd = products.find((p) => p.id === retProdId);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setRetError(null);
                const res = recordOrderReturnOrWarranty({
                  orderId: retTarget.id,
                  type: retType,
                  amount: retType === 'DEVOLUCION_PARCIAL' ? retAmount : undefined,
                  accountId: retAccountId,
                  productId: retProdId || undefined,
                  color: retColor || undefined,
                  quantity: retQty,
                  restock: retRestock,
                  reason: retReason,
                });
                if (!res.ok) {
                  setRetError(res.error || 'No se pudo procesar la operación.');
                  return;
                }
                setRetTarget(null);
              }}
              className="w-full max-w-md space-y-3 rounded-xl border border-zinc-800 bg-[#16181D] p-5 text-xs text-zinc-100"
            >
              <h3 className="text-sm font-semibold text-amber-300">
                Devolución Parcial o Garantía · {retTarget.folio}
              </h3>
              <div>
                <label className="mb-1 block text-zinc-400">Tipo de operación</label>
                <select
                  value={retType}
                  onChange={(e) => {
                    setRetType(e.target.value as 'DEVOLUCION_PARCIAL' | 'GARANTIA');
                    setRetError(null);
                  }}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                >
                  <option value="DEVOLUCION_PARCIAL">
                    Devolución parcial de dinero (reembolsa saldo al cliente)
                  </option>
                  <option value="GARANTIA">
                    Reposición por garantía (entrega nueva unidad y registra costo)
                  </option>
                </select>
              </div>

              {retType === 'DEVOLUCION_PARCIAL' && (
                <>
                  <DecimalInputControl
                    label={`Monto a devolver (Pagado: ${formatMoney(
                      retTarget.paid_amount,
                      settings.currency,
                      settings.exchangeRateCopPerUsd
                    )})`}
                    value={retAmount}
                    onChange={(v) => setRetAmount(Math.min(retTarget.paid_amount, Math.max(0, v)))}
                    min={0}
                    max={retTarget.paid_amount}
                    step={1000}
                    sliderMax={Math.max(10000, retTarget.paid_amount)}
                    prefix="$"
                    suffix="COP"
                  />
                  <div>
                    <label className="mb-1 block text-zinc-400">Cuenta de salida</label>
                    <select
                      value={retAccountId}
                      onChange={(e) => setRetAccountId(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({formatMoney(a.balance, settings.currency, settings.exchangeRateCopPerUsd)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={retRestock}
                      onChange={(e) => setRetRestock(e.target.checked)}
                    />
                    Reintegrar unidad(es) devueltas al inventario
                  </label>
                </>
              )}

              {(retType === 'GARANTIA' || retRestock) && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <select
                    value={retProdId}
                    onChange={(e) => {
                      setRetProdId(e.target.value);
                      setRetColor('');
                    }}
                    className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-2 text-zinc-100"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.stock_current})
                      </option>
                    ))}
                  </select>
                  {retProd?.colorVariants && retProd.colorVariants.length > 0 ? (
                    <select
                      value={
                        retColor ||
                        (retProd.colorVariants.length === 1 ? retProd.colorVariants[0].color : '')
                      }
                      onChange={(e) => setRetColor(e.target.value)}
                      className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-2 text-zinc-100"
                    >
                      {retProd.colorVariants.length > 1 && <option value="">Color...</option>}
                      {retProd.colorVariants.map((cv) => (
                        <option key={cv.color} value={cv.color}>
                          {cv.color} ({cv.quantity})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      placeholder="Color (opcional)"
                      value={retColor}
                      onChange={(e) => setRetColor(e.target.value)}
                      className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-2 text-zinc-100"
                    />
                  )}
                  <input
                    type="number"
                    min={1}
                    value={retQty}
                    onChange={(e) => setRetQty(Number(e.target.value))}
                    className="rounded-lg border border-zinc-800 bg-[#0D0E12] px-2.5 py-2 text-zinc-100"
                    placeholder="Cant."
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-zinc-400">Motivo / Evidencia</label>
                <input
                  required
                  value={retReason}
                  onChange={(e) => setRetReason(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                />
              </div>

              {retError && (
                <p className="rounded border border-red-500/40 bg-red-500/10 p-2 text-[11px] text-red-300">
                  {retError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRetTarget(null)}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-amber-500 px-4 py-1.5 font-semibold text-zinc-950"
                >
                  {retType === 'DEVOLUCION_PARCIAL' ? 'Aplicar Devolución' : 'Registrar Garantía'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Cancel Order Resolution Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              cancelOrder(
                cancelTarget.id,
                cancelReason,
                cancelInvMode,
                cancelRefund,
                cancelRefund ? cancelRefundAmount : 0
              );
              setCancelTarget(null);
            }}
            className="w-full max-w-md space-y-4 rounded-xl border border-zinc-800 bg-[#16181D] p-5 text-xs text-zinc-100"
          >
            <h3 className="text-sm font-semibold text-red-400">
              Cancelar Pedido · {cancelTarget.folio}
            </h3>
            <div>
              <label className="mb-1 block text-zinc-400">Motivo de cancelación</label>
              <input
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
              />
            </div>
            {cancelTarget.status !== 'COTIZACION' && (
              <div>
                <label className="mb-1 block text-zinc-400">Resolución de Inventario</label>
                <select
                  value={cancelInvMode}
                  onChange={(e) => setCancelInvMode(e.target.value as 'RESTOCK' | 'WASTE')}
                  className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
                >
                  <option value="RESTOCK">Reintegrar unidades al inventario disponible</option>
                  <option value="WASTE">Registrar como merma / pérdida (producto ya grabado)</option>
                </select>
              </div>
            )}
            {cancelTarget.paid_amount > 0 && (
              <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#0D0E12] p-3">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={cancelRefund}
                    onChange={(e) => setCancelRefund(e.target.checked)}
                  />
                  <span>Reembolsar dinero recibido (total o parcial)</span>
                </label>
                {cancelRefund && (
                  <DecimalInputControl
                    label={`Monto a reembolsar (Máx: ${formatMoney(
                      cancelTarget.paid_amount,
                      settings.currency,
                      settings.exchangeRateCopPerUsd
                    )})`}
                    value={cancelRefundAmount}
                    onChange={(v) =>
                      setCancelRefundAmount(Math.min(cancelTarget.paid_amount, Math.max(0, v)))
                    }
                    min={0}
                    max={cancelTarget.paid_amount}
                    step={5000}
                    sliderMax={cancelTarget.paid_amount}
                    prefix="$"
                    suffix="COP"
                  />
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-300"
              >
                Volver
              </button>
              <button
                type="submit"
                className="rounded-lg bg-red-600 px-4 py-1.5 font-semibold text-white hover:bg-red-500"
              >
                Confirmar Cancelación
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Partial / Account Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addOrderPayment(payTarget.id, payAmount, payAccountId);
              setPayTarget(null);
            }}
            className="w-full max-w-md space-y-4 rounded-xl border border-zinc-800 bg-[#16181D] p-5 text-xs text-zinc-100"
          >
            <h3 className="text-sm font-semibold text-[#22C55E]">
              Registrar Abono / Pago · {payTarget.folio}
            </h3>
            <div>
              <label className="mb-1 block text-zinc-400">Cuenta donde ingresa el pago</label>
              <select
                value={payAccountId}
                onChange={(e) => setPayAccountId(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-[#0D0E12] px-3 py-2 text-zinc-100"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <DecimalInputControl
              label={`Monto a abonar (Saldo: ${formatMoney(
                Math.max(0, payTarget.total_amount - payTarget.paid_amount),
                settings.currency,
                settings.exchangeRateCopPerUsd
              )})`}
              value={payAmount}
              onChange={(v) =>
                setPayAmount(
                  Math.min(Math.max(0, payTarget.total_amount - payTarget.paid_amount), Math.max(0, v))
                )
              }
              min={0}
              max={Math.max(0, payTarget.total_amount - payTarget.paid_amount)}
              step={5000}
              sliderMax={Math.max(10000, payTarget.total_amount - payTarget.paid_amount)}
              prefix="$"
              suffix="COP"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#22C55E] px-4 py-1.5 font-semibold text-zinc-950"
              >
                Confirmar Pago
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Ticket Modal */}
      {ticketOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-xl border border-zinc-800 bg-[#16181D] p-6 text-xs text-zinc-100 print:border-none print:bg-white print:text-black">
            <div className="flex items-start justify-between border-b border-zinc-800 pb-3 print:border-zinc-300">
              <div>
                <h3 className="text-base font-bold">{settings.businessName}</h3>
                <p className="text-zinc-400">Nota de Venta / Orden de Grabado</p>
              </div>
              <div className="text-right">
                <p className="font-bold">{ticketOrder.folio}</p>
                <p className="text-zinc-400">{formatDateShort(ticketOrder.created_at)}</p>
              </div>
            </div>

            <div className="my-3 space-y-1">
              <p>
                <span className="text-zinc-400">Cliente:</span>{' '}
                {customers.find((c) => c.id === ticketOrder.customer_id)?.name || 'Mostrador'}
              </p>
              <p>
                <span className="text-zinc-400">Método de pago:</span> {ticketOrder.payment_method}
              </p>
            </div>

            <div className="my-3 divide-y divide-zinc-800 border-y border-zinc-800 py-2 print:divide-zinc-300 print:border-zinc-300">
              {ticketOrder.items.map((it) => {
                const p = products.find((x) => x.id === it.product_id);
                return (
                  <div key={it.id} className="flex justify-between py-1.5">
                    <div>
                      <p className="font-medium">
                        {it.quantity}x {p?.name}
                      </p>
                      <p className="text-[11px] text-zinc-400">Grabado: {it.engraving_text}</p>
                    </div>
                    <span className="font-semibold">
                      {formatMoney(
                        it.unit_price * it.quantity,
                        settings.currency,
                        settings.exchangeRateCopPerUsd
                      )}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="space-y-1 text-right">
              <p>
                Total:{' '}
                <strong className="text-sm">
                  {formatMoney(
                    ticketOrder.total_amount,
                    settings.currency,
                    settings.exchangeRateCopPerUsd
                  )}
                </strong>
              </p>
              <p className="text-emerald-400 print:text-black">
                Anticipo / Pagado:{' '}
                {formatMoney(
                  ticketOrder.paid_amount,
                  settings.currency,
                  settings.exchangeRateCopPerUsd
                )}
              </p>
              <p className="text-amber-400 print:text-black">
                Saldo:{' '}
                {formatMoney(
                  Math.max(0, ticketOrder.total_amount - ticketOrder.paid_amount),
                  settings.currency,
                  settings.exchangeRateCopPerUsd
                )}
              </p>
            </div>

            <div className="no-print mt-5 flex justify-end gap-2">
              <button
                onClick={() => setTicketOrder(null)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300"
              >
                Cerrar
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Printer className="h-3.5 w-3.5" /> Imprimir Nota
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Formal Invoice Modal */}
      {invoiceOrder && (() => {
        const liveOrder = orders.find((o) => o.id === invoiceOrder.id) || invoiceOrder;
        const cust = customers.find((c) => c.id === liveOrder.customer_id);
        const invoiceLineRows = liveOrder.items.map((it) => {
          const p = products.find((x) => x.id === it.product_id);
          const srv = engravingServices.find((s) => s.id === it.engraving_service_id);
          const engravingUnitPrice =
            typeof it.engraving_unit_price === 'number'
              ? it.engraving_unit_price
              : Math.min(it.unit_price, Math.max(0, srv?.extra_price ?? 0));
          const productUnitPrice =
            typeof it.product_unit_price === 'number'
              ? it.product_unit_price
              : Math.max(0, it.unit_price - engravingUnitPrice);
          return {
            it,
            p,
            srv,
            productUnitPrice,
            engravingUnitPrice,
            lineProductsSubtotal: productUnitPrice * it.quantity,
            lineEngravingSubtotal: engravingUnitPrice * it.quantity,
            lineTotal: it.unit_price * it.quantity,
          };
        });
        const productsSubtotal = invoiceLineRows.reduce((sum, r) => sum + r.lineProductsSubtotal, 0);
        const engravingSubtotal = invoiceLineRows.reduce((sum, r) => sum + r.lineEngravingSubtotal, 0);
        const partialRefundsTotal = (liveOrder.returns || [])
          .filter((r) => r.type === 'DEVOLUCION_PARCIAL')
          .reduce((sum, r) => sum + r.amount, 0);
        const baseGravable = Math.round(liveOrder.total_amount / 1.19);
        const ivaIncluido = liveOrder.total_amount - baseGravable;
        const balance = Math.max(0, liveOrder.total_amount - liveOrder.paid_amount);

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4">
            <div className="w-full max-w-2xl rounded-xl border border-zinc-800 bg-[#16181D] p-6 text-xs text-zinc-100 print:border-none print:bg-white print:text-black">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800 pb-4 print:border-zinc-300">
                <div className="flex items-center gap-3">
                  <img
                    src="/logo-insignia.jpg"
                    alt={settings.businessName}
                    className="h-14 w-14 shrink-0 rounded-xl object-cover shadow-sm ring-1 ring-white/10 print:ring-zinc-300"
                  />
                  <div>
                    <h3 className="text-lg font-bold">{settings.businessName}</h3>
                    <p className="text-zinc-400 print:text-zinc-600">
                      {settings.businessNit || 'NIT'} · {settings.businessAddress || 'Colombia'}
                    </p>
                    {(settings.businessPhone || settings.businessEmail) && (
                      <p className="text-[11px] text-zinc-500">
                        {[settings.businessPhone, settings.businessEmail]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
                <div className="text-right">
                  <span className="rounded bg-violet-500/15 px-2 py-0.5 text-[11px] font-semibold text-violet-300 print:border print:border-zinc-400 print:text-black">
                    {docMode === 'COTIZACION' ? 'COTIZACIÓN COMERCIAL' : 'FACTURA DE VENTA'}
                  </span>
                  <p className="mt-1 text-base font-bold">
                    {docMode === 'COTIZACION' ? 'COT-' : 'FAC-'}
                    {liveOrder.folio.replace('INS-', '')}
                  </p>
                  <p className="text-zinc-400 print:text-zinc-600">
                    Fecha: {formatDateShort(liveOrder.created_at)}
                  </p>
                </div>
              </div>

              <div className="my-4 grid grid-cols-1 gap-3 rounded-lg bg-[#0D0E12]/60 p-3 sm:grid-cols-2 print:bg-zinc-100">
                <div>
                  <p className="text-[10px] uppercase text-zinc-500">Facturar a</p>
                  <p className="font-semibold">{cust?.name || 'Cliente Mostrador'}</p>
                  {cust?.address && <p className="text-zinc-400 print:text-zinc-700">{cust.address}</p>}
                </div>
                <div className="sm:text-right">
                  <p className="text-[10px] uppercase text-zinc-500">Contacto y Pago</p>
                  {cust?.phone && <p>{cust.phone}</p>}
                  {cust?.email && <p className="text-zinc-400 print:text-zinc-700">{cust.email}</p>}
                  <p className="mt-0.5">Método: {liveOrder.payment_method}</p>
                </div>
              </div>

              <table className="w-full text-left">
                <thead className="border-b border-zinc-800 text-[11px] uppercase text-zinc-500 print:border-zinc-300">
                  <tr>
                    <th className="py-2">Cant.</th>
                    <th className="py-2">Descripción / Grabado</th>
                    <th className="py-2 text-right">V. Unitario</th>
                    <th className="py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70 print:divide-zinc-300">
                  {invoiceLineRows.map(
                    ({
                      it,
                      p,
                      srv,
                      productUnitPrice,
                      engravingUnitPrice,
                      lineEngravingSubtotal,
                      lineTotal,
                    }) => (
                      <tr key={it.id}>
                        <td className="py-2 font-medium">{it.quantity}</td>
                        <td className="py-2">
                          <p className="font-medium">
                            {p?.name}
                            {it.selected_color ? ` (${it.selected_color})` : ''}
                          </p>
                          <p className="text-[11px] text-zinc-400 print:text-zinc-600">
                            {srv?.name}
                            {engravingUnitPrice > 0
                              ? ` (+${formatMoney(
                                  engravingUnitPrice,
                                  settings.currency,
                                  settings.exchangeRateCopPerUsd
                                )} c/u)`
                              : ''}{' '}
                            · "{it.engraving_text}"
                          </p>
                        </td>
                        <td className="py-2 text-right">
                          {formatMoney(
                            productUnitPrice,
                            settings.currency,
                            settings.exchangeRateCopPerUsd
                          )}
                        </td>
                        <td className="py-2 text-right">
                          <p className="font-semibold">
                            {formatMoney(
                              lineTotal,
                              settings.currency,
                              settings.exchangeRateCopPerUsd
                            )}
                          </p>
                          {lineEngravingSubtotal > 0 && (
                            <p className="text-[10px] text-zinc-400 print:text-zinc-600">
                              incl.{' '}
                              {formatMoney(
                                lineEngravingSubtotal,
                                settings.currency,
                                settings.exchangeRateCopPerUsd
                              )}{' '}
                              grabado
                            </p>
                          )}
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>

              <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-t border-zinc-800 pt-4 print:border-zinc-300">
                <label className="no-print inline-flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeIva}
                    onChange={(e) => setIncludeIva(e.target.checked)}
                    className="rounded border-zinc-700"
                  />
                  Mostrar desglose fiscal (IVA 19% incluido)
                </label>

                <div className="ml-auto w-64 space-y-1 text-right">
                  <div className="flex justify-between text-zinc-400 print:text-zinc-700">
                    <span>Subtotal productos:</span>
                    <span>
                      {formatMoney(
                        productsSubtotal,
                        settings.currency,
                        settings.exchangeRateCopPerUsd
                      )}
                    </span>
                  </div>
                  {engravingSubtotal > 0 && (
                    <div className="flex justify-between text-zinc-400 print:text-zinc-700">
                      <span>(+) Grabado / personalización:</span>
                      <span>
                        +{formatMoney(
                          engravingSubtotal,
                          settings.currency,
                          settings.exchangeRateCopPerUsd
                        )}
                      </span>
                    </div>
                  )}
                  {liveOrder.discount_amount > 0 && (
                    <div className="flex justify-between text-emerald-400 print:text-zinc-700">
                      <span>(-) Descuento:</span>
                      <span>
                        -{formatMoney(
                          liveOrder.discount_amount,
                          settings.currency,
                          settings.exchangeRateCopPerUsd
                        )}
                      </span>
                    </div>
                  )}
                  {liveOrder.surcharge_amount > 0 && (
                    <div className="flex justify-between text-zinc-400 print:text-zinc-700">
                      <span>(+) Recargo:</span>
                      <span>
                        +{formatMoney(
                          liveOrder.surcharge_amount,
                          settings.currency,
                          settings.exchangeRateCopPerUsd
                        )}
                      </span>
                    </div>
                  )}
                  {partialRefundsTotal > 0 && (
                    <div className="flex justify-between text-amber-400 print:text-zinc-700">
                      <span>(-) Devoluciones parciales:</span>
                      <span>
                        -{formatMoney(
                          partialRefundsTotal,
                          settings.currency,
                          settings.exchangeRateCopPerUsd
                        )}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-zinc-800 pt-1 text-sm font-bold print:border-zinc-300">
                    <span>Total a cobrar:</span>
                    <span>
                      {formatMoney(
                        liveOrder.total_amount,
                        settings.currency,
                        settings.exchangeRateCopPerUsd
                      )}
                    </span>
                  </div>
                  {includeIva && (
                    <div className="space-y-0.5 rounded bg-[#0D0E12]/60 px-2 py-1 text-[10px] text-zinc-400 print:bg-zinc-100 print:text-zinc-700">
                      <div className="flex justify-between">
                        <span>Base gravable (sin IVA):</span>
                        <span>
                          {formatMoney(
                            baseGravable,
                            settings.currency,
                            settings.exchangeRateCopPerUsd
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>IVA (19% incluido):</span>
                        <span>
                          {formatMoney(
                            ivaIncluido,
                            settings.currency,
                            settings.exchangeRateCopPerUsd
                          )}
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="flex justify-between text-[#22C55E] print:text-black">
                    <span>Pagado:</span>
                    <span>
                      {formatMoney(
                        liveOrder.paid_amount,
                        settings.currency,
                        settings.exchangeRateCopPerUsd
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between text-amber-400 print:text-black">
                    <span>Saldo:</span>
                    <span>
                      {formatMoney(balance, settings.currency, settings.exchangeRateCopPerUsd)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="no-print mt-5 flex justify-end gap-2">
                <button
                  onClick={() => setInvoiceOrder(null)}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300"
                >
                  Cerrar
                </button>
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-violet-500"
                >
                  <Printer className="h-3.5 w-3.5" /> Imprimir / Guardar PDF
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* WhatsApp Modal */}
      {waOrder && (() => {
        const cust = customers.find((c) => c.id === waOrder.customer_id);
        return (
          <WhatsAppModal
            recipientName={cust?.name || 'Cliente'}
            recipientPhone={cust?.phone || ''}
            initialTemplateId={getDefaultTemplateIdForOrderStatus(waOrder.status)}
            templates={getCustomerOrderTemplates(
              cust,
              waOrder,
              settings.businessName,
              settings.currency,
              settings.exchangeRateCopPerUsd
            )}
            onClose={() => setWaOrder(null)}
          />
        );
      })()}
    </div>
  );
};

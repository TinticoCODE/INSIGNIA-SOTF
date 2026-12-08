import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { fetchUsdToCopRate } from '../services/exchangeRate';
import { db, isFirebaseConfigured } from '../services/firebase';
import { computeFinancialMetrics, type ReconciliationIssue, type UnifiedFinancialMetrics } from '../utils/financeEngine';
import { getLocalDateIso } from '../utils/format';
import {
  canDistributeProfit,
  canManageFinance,
  canManageInventory,
  canManageSales,
  canManageSecurity,
  canReverseAccounting,
} from '../utils/permissions';
import { useAuth, type AuthUser } from './AuthContext';
import type {
  AppSettings,
  AuditLog,
  BusinessAsset,
  Category,
  Customer,
  EngravingService,
  Expense,
  FinancialAccount,
  InventoryMovement,
  InventoryMovementType,
  LedgerEntry,
  MarketingCampaign,
  Order,
  OrderReturnRecord,
  OrderStatus,
  Product,
  ProductLot,
  ProfitFund,
  PurchaseOrder,
  Supplier,
  TeamMember,
  UserRole,
} from '../types/erp';
import {
  DEFAULT_SETTINGS,
  SEED_ACCOUNTS,
  SEED_ASSETS,
  SEED_CAMPAIGNS,
  SEED_CATEGORIES,
  SEED_CUSTOMERS,
  SEED_ENGRAVING_SERVICES,
  SEED_EXPENSES,
  SEED_FUNDS,
  SEED_LEDGER,
  SEED_MOVEMENTS,
  SEED_ORDERS,
  SEED_PRODUCTS,
  SEED_PURCHASE_ORDERS,
  SEED_SUPPLIERS,
} from '../data/seed';

interface StoreState {
  categories: Category[];
  products: Product[];
  engravingServices: EngravingService[];
  movements: InventoryMovement[];
  customers: Customer[];
  suppliers: Supplier[];
  orders: Order[];
  purchaseOrders: PurchaseOrder[];
  accounts: FinancialAccount[];
  expenses: Expense[];
  assets: BusinessAsset[];
  ledger: LedgerEntry[];
  funds: ProfitFund[];
  campaigns: MarketingCampaign[];
  auditLogs: AuditLog[];
  teamMembers: TeamMember[];
  settings: AppSettings;
}

export interface AutoSnapshot {
  id: string;
  createdAt: string;
  reason: string;
  productsCount: number;
  ordersCount: number;
  cashBalance: number;
  payload: StoreState;
}

interface StoreContextValue extends StoreState {
  isOnline: boolean;
  cloudReady: boolean;
  cloudSyncStatus: 'synced' | 'saving' | 'error';
  cloudSyncError: string | null;
  retryCloudSync: () => void;
  financialMetrics: UnifiedFinancialMetrics;
  autoSnapshots: AutoSnapshot[];
  createAutoSnapshot: (reason?: string) => void;
  restoreAutoSnapshot: (snapshotId: string) => { ok: boolean; error?: string };
  deleteAutoSnapshot: (snapshotId: string) => void;
  updateSettings: (partial: Partial<AppSettings>) => void;
  refreshExchangeRate: () => Promise<void>;
  isFetchingRate: boolean;
  resetDemoData: () => void;
  addAuditLog: (action: string, module: string) => void;
  // Categories & Products
  addCategory: (cat: Omit<Category, 'id'>) => void;
  addProduct: (prod: Omit<Product, 'id'>) => Product;
  importProductsBulk: (items: Omit<Product, 'id'>[]) => { ok: boolean; added: number; error?: string };
  updateProduct: (id: string, partial: Partial<Product>) => void;
  recordMovement: (
    productId: string,
    type: InventoryMovementType,
    quantity: number,
    notes: string,
    color?: string
  ) => { ok: boolean; error?: string };
  updateProductLotCost: (productId: string, lotId: string, newUnitCost: number) => void;
  recalculateLegacyInventoryCosts: () => { updatedCount: number };
  // Orders & Production
  createOrder: (
    order: Omit<Order, 'id' | 'folio' | 'created_at'>
  ) => { ok: boolean; order?: Order; error?: string };
  updateOrderStatus: (orderId: string, status: OrderStatus) => void;
  updateOrderProduction: (
    orderId: string,
    partial: Partial<Pick<Order, 'client_approved' | 'design_minutes' | 'production_minutes' | 'status' | 'delivery_date'>>
  ) => void;
  addOrderPayment: (
    orderId: string,
    amount: number,
    accountId?: string
  ) => { ok: boolean; error?: string };
  reverseLedgerEntry: (entryId: string, reason: string) => { ok: boolean; error?: string };
  resolveReconciliationIssue: (
    issue: ReconciliationIssue,
    reason: string,
    mode?: 'REFUND' | 'KEEP_PENALTY' | 'SYNC_COLORS_TO_PHYSICAL' | 'SYNC_PHYSICAL_TO_COLORS'
  ) => { ok: boolean; error?: string };
  cancelOrder: (
    orderId: string,
    reason: string,
    inventoryResolution: 'RESTOCK' | 'WASTE',
    refundPayment: boolean,
    refundAmountOverride?: number
  ) => { ok: boolean; error?: string };
  recordOrderReturnOrWarranty: (params: {
    orderId: string;
    type: 'DEVOLUCION_PARCIAL' | 'GARANTIA';
    amount?: number;
    accountId?: string;
    productId?: string;
    color?: string;
    quantity?: number;
    restock?: boolean;
    reason: string;
  }) => { ok: boolean; error?: string };
  // Engraving Services
  updateEngravingService: (id: string, partial: Partial<EngravingService>) => void;
  addEngravingService: (srv: Omit<EngravingService, 'id'>) => void;
  deleteEngravingService: (id: string) => void;
  // Customers & Suppliers
  addCustomer: (
    customer: Omit<Customer, 'id' | 'created_at'>
  ) => { ok: boolean; customer?: Customer; error?: string };
  addSupplier: (supplier: Omit<Supplier, 'id'>) => void;
  createPurchaseOrder: (
    po: Omit<PurchaseOrder, 'id' | 'folio' | 'created_at' | 'status'>
  ) => { ok: boolean; error?: string };
  // Finance & Profit Distribution
  addExpense: (exp: Omit<Expense, 'id' | 'created_at'>) => { ok: boolean; error?: string };
  toggleClosedPeriod: (period: string) => { ok: boolean; error?: string };
  addAsset: (asset: {
    name: string;
    purchase_value: number;
    useful_life_months: number;
  }) => { ok: boolean; error?: string };
  injectCapital: (accountId: string, amount: number, notes: string) => { ok: boolean; error?: string };
  transferBetweenAccounts: (
    fromId: string,
    toId: string,
    amount: number,
    notes: string
  ) => { ok: boolean; error?: string };
  updateFundPercentages: (updates: { id: string; percentage: number }[]) => boolean;
  distributeProfit: (amount: number) => { ok: boolean; error?: string };
  // Marketing & Team & Backup
  addCampaign: (camp: Omit<MarketingCampaign, 'id'>) => void;
  addTeamMember: (member: { name: string; email: string; role: UserRole }) => void;
  toggleTeamMember: (id: string) => void;
  convertQuoteToOrder: (orderId: string) => { ok: boolean; error?: string };
  restoreBackup: (backupData: Partial<StoreState>) => void;
}

const getStorageKey = (uid?: string) => `insignia_studio_prod_v2_${uid || 'local'}`;
const getPendingSyncKey = (uid?: string) => `insignia_studio_pending_sync_v1_${uid || 'local'}`;
const getAutoSnapshotsKey = (uid?: string) =>
  `insignia_studio_auto_snapshots_v2_${uid || 'local'}`;
const MAX_AUTO_SNAPSHOTS = 5;

const STORE_STATE_KEYS: (keyof StoreState)[] = [
  'categories',
  'products',
  'engravingServices',
  'movements',
  'customers',
  'suppliers',
  'orders',
  'purchaseOrders',
  'accounts',
  'expenses',
  'assets',
  'ledger',
  'funds',
  'campaigns',
  'auditLogs',
  'teamMembers',
  'settings',
];

function stripCloudMeta(raw: Record<string, unknown>): Partial<StoreState> {
  const clean: Record<string, unknown> = {};
  for (const key of STORE_STATE_KEYS) {
    if (key in raw && raw[key] !== undefined) {
      clean[key] = raw[key];
    }
  }
  return clean as Partial<StoreState>;
}

function sanitizeForFirestore<T>(payload: T): T {
  // Elimina recursivamente cualquier propiedad `undefined` y reemplaza NaN/Infinity por 0
  return JSON.parse(
    JSON.stringify(payload, (_key, value) => {
      if (typeof value === 'number' && !Number.isFinite(value)) return 0;
      return value;
    })
  ) as T;
}

interface PendingCloudSync {
  updatedAt: number;
  state: StoreState;
}

function loadPendingCloudSync(uid?: string): PendingCloudSync | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(getPendingSyncKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingCloudSync>;
    if (parsed && parsed.state && typeof parsed.updatedAt === 'number') {
      return { updatedAt: parsed.updatedAt, state: parsed.state };
    }
  } catch {
    // Ignore
  }
  return null;
}

function savePendingCloudSync(uid: string | undefined, nextState: StoreState) {
  if (!uid) return;
  try {
    localStorage.setItem(
      getPendingSyncKey(uid),
      JSON.stringify({ updatedAt: Date.now(), state: nextState })
    );
  } catch {
    // Ignore quota errors
  }
}

function clearPendingCloudSync(uid?: string) {
  if (!uid) return;
  try {
    localStorage.removeItem(getPendingSyncKey(uid));
  } catch {
    // Ignore
  }
}

function purgeLegacyQaStorageOnce() {
  try {
    if (localStorage.getItem('insignia_studio_v2_purged') === '1') return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (
        k &&
        (k.startsWith('insignia_erp_prod_v1_') ||
          k.startsWith('insignia_erp_auto_snapshots_v1_') ||
          k === 'insignia_erp_pos_draft_v1' ||
          k === 'insignia_erp_pos_drafts_list_v1')
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
    localStorage.setItem('insignia_studio_v2_purged', '1');
  } catch {
    // Ignore storage errors
  }
}

function loadAutoSnapshotsForUser(uid?: string): AutoSnapshot[] {
  try {
    const raw = localStorage.getItem(getAutoSnapshotsKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_AUTO_SNAPSHOTS) : [];
  } catch {
    return [];
  }
}

function createInitialStateForUser(user: AuthUser | null): StoreState {
  const userName = user?.displayName || DEFAULT_SETTINGS.userName;
  const userEmail = user?.email || DEFAULT_SETTINGS.userEmail;
  return {
    categories: SEED_CATEGORIES,
    products: SEED_PRODUCTS,
    engravingServices: SEED_ENGRAVING_SERVICES,
    movements: SEED_MOVEMENTS,
    customers: SEED_CUSTOMERS,
    suppliers: SEED_SUPPLIERS,
    orders: SEED_ORDERS,
    purchaseOrders: SEED_PURCHASE_ORDERS,
    accounts: SEED_ACCOUNTS,
    expenses: SEED_EXPENSES,
    assets: SEED_ASSETS,
    ledger: SEED_LEDGER,
    funds: SEED_FUNDS,
    campaigns: SEED_CAMPAIGNS,
    auditLogs: [
      {
        id: `aud-init-${Date.now()}`,
        user_name: userName,
        role: 'Propietario',
        action: `Inicializó espacio privado para ${userEmail}`,
        module: 'Sistema',
        created_at: new Date().toISOString(),
      },
    ],
    teamMembers: [
      {
        id: 'tm-owner',
        name: userName,
        email: userEmail,
        role: 'Propietario',
        active: true,
      },
    ],
    settings: {
      ...DEFAULT_SETTINGS,
      userName,
      userEmail,
    },
  };
}

function normalizeEngravingServices(services?: EngravingService[]): EngravingService[] {
  if (!services || services.length === 0) return SEED_ENGRAVING_SERVICES;
  return services.map((s) =>
    s.id === 'srv-texto' && s.name === 'Texto Simple (Nombre / Iniciales)' && s.extra_price === 12000
      ? {
          ...s,
          name: 'Texto Simple (Grabado Básico Incluido)',
          extra_price: 0,
          description: 'Incluido en el precio base del producto (nombre o iniciales)',
        }
      : s
  );
}

function resolveVariantColor(
  prod: Product,
  requestedColor?: string
): { resolved?: string; requiredMissing?: boolean } {
  if (!prod.colorVariants || prod.colorVariants.length === 0) {
    return { resolved: requestedColor?.trim() || undefined };
  }
  const cleanReq = requestedColor?.trim();
  if (cleanReq) {
    const match = prod.colorVariants.find(
      (cv) => cv.color.toLowerCase() === cleanReq.toLowerCase()
    );
    return { resolved: match?.color || cleanReq };
  }
  if (prod.colorVariants.length === 1) {
    return { resolved: prod.colorVariants[0].color };
  }
  const availableVariants = prod.colorVariants.filter((cv) => cv.quantity > 0);
  if (availableVariants.length === 1) {
    return { resolved: availableVariants[0].color };
  }
  return { requiredMissing: true };
}

function validateOrderItemsStock<
  T extends { product_id: string; quantity: number; selected_color?: string }
>(
  items: T[],
  products: Product[]
): { ok: boolean; error?: string; normalizedItems?: T[] } {
  const normalizedItems: T[] = [];
  const totalByProd: Record<string, number> = {};
  const totalByProdColor: Record<string, { product: Product; color: string; qty: number }> = {};

  for (const it of items) {
    const prod = products.find((p) => p.id === it.product_id);
    if (!prod) {
      return { ok: false, error: `Producto no encontrado (${it.product_id}).` };
    }
    if (it.quantity <= 0) {
      return { ok: false, error: `Cantidad inválida para "${prod.name}".` };
    }

    const { resolved, requiredMissing } = resolveVariantColor(prod, it.selected_color);
    if (requiredMissing) {
      return {
        ok: false,
        error: `Debes seleccionar un color específico para "${prod.name}" porque tiene múltiples variantes.`,
      };
    }

    totalByProd[prod.id] = (totalByProd[prod.id] || 0) + it.quantity;
    if (prod.colorVariants && prod.colorVariants.length > 0 && resolved) {
      const key = `${prod.id}::${resolved.toLowerCase()}`;
      if (!totalByProdColor[key]) {
        totalByProdColor[key] = { product: prod, color: resolved, qty: 0 };
      }
      totalByProdColor[key].qty += it.quantity;
    }

    normalizedItems.push({ ...it, selected_color: resolved });
  }

  for (const [prodId, reqQty] of Object.entries(totalByProd)) {
    const prod = products.find((p) => p.id === prodId)!;
    if (prod.stock_current < reqQty) {
      return {
        ok: false,
        error: `Stock insuficiente para "${prod.name}". Disponible: ${prod.stock_current}, solicitado: ${reqQty}.`,
      };
    }
  }

  for (const entry of Object.values(totalByProdColor)) {
    const variant = entry.product.colorVariants?.find(
      (cv) => cv.color.toLowerCase() === entry.color.toLowerCase()
    );
    const avail = variant?.quantity ?? 0;
    if (avail < entry.qty) {
      return {
        ok: false,
        error: `Stock insuficiente para "${entry.product.name}" en color ${entry.color}. Disponible: ${avail}, solicitado: ${entry.qty}.`,
      };
    }
  }

  return { ok: true, normalizedItems };
}

function recalculateProductsFromHistory(
  products: Product[],
  purchaseOrders: PurchaseOrder[],
  orders: Order[],
  movements: InventoryMovement[]
): { products: Product[]; updatedCount: number } {
  let updatedCount = 0;

  const nextProducts = products.map((p) => {
    const poEntries = purchaseOrders
      .slice()
      .reverse()
      .flatMap((po) =>
        po.items
          .filter((it) => it.product_id === p.id)
          .map((it, idx) => ({
            po,
            item: it,
            idx,
          }))
      );

    // Infer most frequent supplier if missing
    let inferredSupId = p.supplier_id;
    if (!inferredSupId && poEntries.length > 0) {
      const counts: Record<string, number> = {};
      poEntries.forEach(({ po }) => {
        counts[po.supplier_id] = (counts[po.supplier_id] || 0) + 1;
      });
      inferredSupId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    }

    // If lots already exist, just compute exact weighted average from lots
    if (p.lots && p.lots.length > 0) {
      const totalQty = p.lots.reduce((s, l) => s + Math.max(0, l.quantity), 0);
      const totalVal = p.lots.reduce((s, l) => s + Math.max(0, l.quantity) * l.unit_cost, 0);
      const weighted = totalQty > 0 ? Math.round((totalVal / totalQty) * 100) / 100 : p.cost_price;
      const changed = weighted !== p.cost_price || inferredSupId !== p.supplier_id;
      if (changed) updatedCount += 1;
      return changed ? { ...p, cost_price: weighted, supplier_id: inferredSupId } : p;
    }

    // Legacy product without lots: reconstruct lots from purchase orders + initial stock
    if (poEntries.length === 0) {
      if (p.stock_current > 0) {
        const initLots: ProductLot[] =
          p.colorVariants && p.colorVariants.length > 0
            ? p.colorVariants
                .filter((cv) => cv.quantity > 0)
                .map((cv, cIdx) => ({
                  id: `lot-init-${p.id}-${cIdx}`,
                  lot: p.lot || 'Inicial',
                  color: cv.color,
                  quantity: cv.quantity,
                  unit_cost: p.cost_price,
                  created_at: new Date().toISOString(),
                }))
            : [
                {
                  id: `lot-init-${p.id}-0`,
                  lot: p.lot || 'Inicial',
                  color: p.color || 'Estándar',
                  quantity: p.stock_current,
                  unit_cost: p.cost_price,
                  created_at: new Date().toISOString(),
                },
              ];
        updatedCount += 1;
        return { ...p, lots: initLots, supplier_id: inferredSupId };
      }
      return p;
    }

    const purchasedQty = poEntries.reduce((s, e) => s + e.item.quantity, 0);
    const soldQty = orders
      .filter((o) => o.status !== 'CANCELADO' && o.status !== 'COTIZACION')
      .reduce(
        (s, o) =>
          s +
          o.items
            .filter((it) => it.product_id === p.id)
            .reduce((acc, it) => acc + it.quantity, 0),
        0
      );
    const mermaQty = movements
      .filter((m) => m.product_id === p.id && m.type === 'OUT_WASTE_MERMA')
      .reduce((s, m) => s + Math.abs(m.quantity), 0);

    const initialQty = Math.max(0, p.stock_current + soldQty + mermaQty - purchasedQty);

    // Estimate initial unit cost from earliest pre-PO order or minimum PO cost
    const firstPoTime = new Date(poEntries[0].po.created_at).getTime();
    const earlierOrderCost = orders
      .filter((o) => new Date(o.created_at).getTime() < firstPoTime)
      .flatMap((o) => o.items.filter((it) => it.product_id === p.id))
      .map((it) => it.unit_cost)[0];

    const initialUnitCost =
      earlierOrderCost && earlierOrderCost > 0
        ? earlierOrderCost
        : Math.min(p.cost_price, ...poEntries.map((e) => e.item.unit_cost));

    const rebuiltLots: ProductLot[] = [];
    if (initialQty > 0) {
      rebuiltLots.push({
        id: `lot-init-${p.id}-legacy`,
        lot: 'Inicial',
        color: p.color || p.colorVariants?.[0]?.color || 'Estándar',
        quantity: initialQty,
        unit_cost: initialUnitCost,
        created_at: poEntries[0].po.created_at,
      });
    }

    poEntries.forEach(({ po, item, idx }) => {
      rebuiltLots.push({
        id: `lot-po-${po.id}-${idx}`,
        lot: item.lot?.trim() || po.folio,
        color: item.color?.trim() || p.color || 'Estándar',
        quantity: item.quantity,
        unit_cost: item.unit_cost,
        created_at: po.created_at,
      });
    });

    const totalQty = rebuiltLots.reduce((s, l) => s + l.quantity, 0);
    const totalVal = rebuiltLots.reduce((s, l) => s + l.quantity * l.unit_cost, 0);
    const weightedAvg =
      totalQty > 0 ? Math.round((totalVal / totalQty) * 100) / 100 : p.cost_price;

    updatedCount += 1;
    return {
      ...p,
      cost_price: weightedAvg,
      supplier_id: inferredSupId,
      lots: rebuiltLots,
    };
  });

  return { products: nextProducts, updatedCount };
}

function hydrateStoreState(
  raw: Partial<StoreState>,
  user: AuthUser | null,
  base?: StoreState
): StoreState {
  const fallback = base ?? createInitialStateForUser(user);
  const cleanRaw = stripCloudMeta(raw as unknown as Record<string, unknown>);
  const rawProducts: Product[] = cleanRaw.products ?? fallback.products;
  const rawPOs: PurchaseOrder[] = cleanRaw.purchaseOrders ?? fallback.purchaseOrders;
  const rawOrders: Order[] = cleanRaw.orders ?? fallback.orders;
  const rawMovs: InventoryMovement[] = cleanRaw.movements ?? fallback.movements;
  const { products: migratedProducts } = recalculateProductsFromHistory(
    rawProducts,
    rawPOs,
    rawOrders,
    rawMovs
  );
  return {
    ...fallback,
    ...cleanRaw,
    products: migratedProducts,
    engravingServices: normalizeEngravingServices(cleanRaw.engravingServices),
    settings: {
      ...fallback.settings,
      ...cleanRaw.settings,
      userName: user?.displayName || cleanRaw.settings?.userName || fallback.settings.userName,
      userEmail: user?.email || cleanRaw.settings?.userEmail || fallback.settings.userEmail,
    },
  };
}

function loadStateForUser(user: AuthUser | null): StoreState {
  purgeLegacyQaStorageOnce();
  const fallback = createInitialStateForUser(user);
  try {
    // Si hay cambios locales pendientes de subir a Firestore tras un refresco rápido, priorizarlos
    const pending = loadPendingCloudSync(user?.uid);
    if (pending?.state) {
      return hydrateStoreState(pending.state, user, fallback);
    }
    const raw = localStorage.getItem(getStorageKey(user?.uid));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoreState>;
      return hydrateStoreState(parsed, user, fallback);
    }
  } catch {
    // Fallback
  }
  return fallback;
}

const StoreContext = createContext<StoreContextValue | null>(null);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [state, setStateRaw] = useState<StoreState>(() => loadStateForUser(user));
  const latestStateRef = useRef<StoreState>(state);
  const userRef = useRef<AuthUser | null>(user);
  userRef.current = user;

  const [isFetchingRate, setIsFetchingRate] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const cloudLoadedRef = useRef(false);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'synced' | 'saving' | 'error'>('synced');
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const writeInFlightRef = useRef(false);
  const queuedWriteRef = useRef<StoreState | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cloudVersionRef = useRef(0);
  const deviceIdRef = useRef(`dev-${Math.random().toString(36).slice(2, 10)}`);
  const lastAutoSnapTimeRef = useRef(0);
  const [autoSnapshots, setAutoSnapshots] = useState<AutoSnapshot[]>(() =>
    loadAutoSnapshotsForUser(user?.uid)
  );

  // Cola serializada de escritura inmediata (0ms) a Firestore sin pérdidas por debounce ni conflictos
  const drainCloudWriteQueue = useCallback(() => {
    const activeUser = userRef.current;
    if (!activeUser || !isFirebaseConfigured || !db) return;
    if (!cloudLoadedRef.current) return;
    if (writeInFlightRef.current) return;

    const job = queuedWriteRef.current;
    if (!job) return;
    queuedWriteRef.current = null;

    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    const targetUid = activeUser.uid;
    const ref = doc(db, 'users', targetUid, 'erp', 'production');
    writeInFlightRef.current = true;
    setCloudSyncStatus('saving');
    setCloudSyncError(null);

    const nextVersion = cloudVersionRef.current + 1;
    cloudVersionRef.current = nextVersion;

    const payload = sanitizeForFirestore({
      ...stripCloudMeta(job as unknown as Record<string, unknown>),
      syncVersion: nextVersion,
      lastDeviceId: deviceIdRef.current,
      updatedAt: Date.now(),
    });

    setDoc(ref, payload)
      .then(() => {
        writeInFlightRef.current = false;
        // Si cambió de cuenta mientras subía, ignorar estado de la cuenta previa
        if (userRef.current?.uid !== targetUid) return;

        if (queuedWriteRef.current) {
          drainCloudWriteQueue();
        } else {
          clearPendingCloudSync(targetUid);
          setCloudSyncStatus('synced');
          setCloudSyncError(null);
        }
      })
      .catch((err) => {
        writeInFlightRef.current = false;
        console.error('[Firestore Write Error]', err);
        if (userRef.current?.uid !== targetUid) return;

        // Reencolar para reintento automático sin perder el estado local
        if (!queuedWriteRef.current) {
          queuedWriteRef.current = job;
        }
        setCloudSyncStatus('error');
        setCloudSyncError(
          err instanceof Error ? err.message : 'Error guardando cambios en Firestore.'
        );
        if (!retryTimerRef.current) {
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            if (navigator.onLine) {
              drainCloudWriteQueue();
            }
          }, 4000);
        }
      });
  }, []);

  const enqueueCloudWrite = useCallback(
    (nextState: StoreState) => {
      const activeUser = userRef.current;
      if (!activeUser || !isFirebaseConfigured || !db) return;
      queuedWriteRef.current = nextState;
      setCloudSyncStatus('saving');
      setCloudSyncError(null);
      drainCloudWriteQueue();
    },
    [drainCloudWriteQueue]
  );

  const retryCloudSync = useCallback(() => {
    const activeUser = userRef.current;
    if (!activeUser || !isFirebaseConfigured || !db) return;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    const pending = loadPendingCloudSync(activeUser.uid);
    const targetState = queuedWriteRef.current || pending?.state || latestStateRef.current;
    enqueueCloudWrite(targetState);
  }, [enqueueCloudWrite]);

  // Setter principal para TODA mutación operativa del usuario:
  // guarda en localStorage + bandera pendiente sincrónicamente y dispara Firestore en 0ms
  const setState = useCallback(
    (updater: StoreState | ((prev: StoreState) => StoreState)) => {
      const prev = latestStateRef.current;
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next === prev) return;

      latestStateRef.current = next;
      setStateRaw(next);

      const uid = userRef.current?.uid;
      try {
        localStorage.setItem(getStorageKey(uid), JSON.stringify(next));
      } catch {
        // Ignore quota errors
      }
      savePendingCloudSync(uid, next);
      enqueueCloudWrite(next);
    },
    [enqueueCloudWrite]
  );

  // Recargar estado aislado cuando cambia la cuenta de Google (user.uid)
  useEffect(() => {
    cloudLoadedRef.current = false;
    cloudVersionRef.current = 0;
    writeInFlightRef.current = false;
    queuedWriteRef.current = null;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    const loaded = loadStateForUser(user);
    latestStateRef.current = loaded;
    setStateRaw(loaded);
    setAutoSnapshots(loadAutoSnapshotsForUser(user?.uid));
  }, [user?.uid]);

  const persistAutoSnapshots = useCallback(
    (next: AutoSnapshot[]) => {
      const trimmed = next.slice(0, MAX_AUTO_SNAPSHOTS);
      setAutoSnapshots(trimmed);
      try {
        localStorage.setItem(getAutoSnapshotsKey(user?.uid), JSON.stringify(trimmed));
      } catch {
        // Ignorar límite de cuota si el estado es muy grande
      }
    },
    [user?.uid]
  );

  const captureSnapshotNow = useCallback(
    (sourceState: StoreState, reason: string) => {
      const snap: AutoSnapshot = {
        id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: new Date().toISOString(),
        reason,
        productsCount: sourceState.products.length,
        ordersCount: sourceState.orders.length,
        cashBalance: sourceState.accounts.reduce((s, a) => s + a.balance, 0),
        payload: sourceState,
      };
      lastAutoSnapTimeRef.current = Date.now();
      const current = loadAutoSnapshotsForUser(user?.uid);
      persistAutoSnapshots([snap, ...current]);
    },
    [user?.uid, persistAutoSnapshots]
  );

  const createAutoSnapshot = useCallback(
    (reason = 'Punto de restauración manual') => {
      captureSnapshotNow(state, reason);
    },
    [state, captureSnapshotNow]
  );

  const deleteAutoSnapshot = useCallback(
    (snapshotId: string) => {
      if (!canManageSecurity(state.settings.userRole)) return;
      persistAutoSnapshots(autoSnapshots.filter((s) => s.id !== snapshotId));
    },
    [state.settings.userRole, autoSnapshots, persistAutoSnapshots]
  );

  // Captura automática periódica (cada 5 minutos si hay datos operativos)
  useEffect(() => {
    if (state.products.length === 0 && state.orders.length === 0) return;
    const now = Date.now();
    if (now - lastAutoSnapTimeRef.current < 5 * 60 * 1000) return;
    captureSnapshotNow(state, 'Respaldo automático periódico');
  }, [state, captureSnapshotNow]);

  // Guardar en localStorage aislado por UID
  useEffect(() => {
    try {
      localStorage.setItem(getStorageKey(user?.uid), JSON.stringify(state));
    } catch {
      // Ignore quota errors
    }
  }, [state, user?.uid]);

  // Sincronización multi-pestaña en tiempo real (evita ventas simultáneas sobre stock obsoleto)
  useEffect(() => {
    const storageKey = getStorageKey(user?.uid);
    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== storageKey || !ev.newValue) return;
      if (writeInFlightRef.current || queuedWriteRef.current) return;
      try {
        const reloaded = loadStateForUser(user);
        latestStateRef.current = reloaded;
        setStateRaw(reloaded);
      } catch {
        // Ignorar JSON corrupto
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [user]);

  // Advertencia suave si el usuario intenta cerrar/refrescar durante los ~200ms de subida
  useEffect(() => {
    if (cloudSyncStatus !== 'saving') return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [cloudSyncStatus]);

  // Suscripción en tiempo real a Firestore para esta sesión de Google específica
  useEffect(() => {
    if (!user || !isFirebaseConfigured || !db) {
      cloudLoadedRef.current = true;
      setCloudReady(true);
      return;
    }
    setCloudReady(false);
    const ref = doc(db, 'users', user.uid, 'erp', 'production');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const rawData = snap.exists()
          ? (snap.data() as Record<string, unknown> & {
              syncVersion?: number;
              lastDeviceId?: string;
            })
          : null;
        const remoteVersion = typeof rawData?.syncVersion === 'number' ? rawData.syncVersion : 0;

        // CARGA INICIAL
        if (!cloudLoadedRef.current) {
          cloudLoadedRef.current = true;
          cloudVersionRef.current = Math.max(cloudVersionRef.current, remoteVersion);

          // Si hubo un refresco inmediato antes de completar un guardado local previo,
          // conservar los cambios locales (ej. cotización/pedido recién creado) y subirlos YA a Firestore.
          const pendingLocal = loadPendingCloudSync(user.uid);
          if (pendingLocal?.state) {
            const hydratedPending = hydrateStoreState(pendingLocal.state, user, latestStateRef.current);
            latestStateRef.current = hydratedPending;
            setStateRaw(hydratedPending);
            setCloudReady(true);
            enqueueCloudWrite(hydratedPending);
            return;
          }

          if (rawData) {
            const hydratedRemote = hydrateStoreState(
              rawData as Partial<StoreState>,
              user,
              latestStateRef.current
            );
            latestStateRef.current = hydratedRemote;
            setStateRaw(hydratedRemote);
            try {
              localStorage.setItem(getStorageKey(user.uid), JSON.stringify(hydratedRemote));
            } catch {
              // Ignore
            }
          } else {
            const fresh = createInitialStateForUser(user);
            latestStateRef.current = fresh;
            setStateRaw(fresh);
            enqueueCloudWrite(fresh);
          }

          setCloudReady(true);
          // Si el usuario alcanzó a mutar antes de terminar la carga inicial, drenar la cola ahora
          if (queuedWriteRef.current) {
            drainCloudWriteQueue();
          }
          return;
        }

        // ACTUALIZACIONES EN VIVO POSTERIORES (solo desde OTRO dispositivo/pestaña más reciente)
        if (!rawData) return;
        if (snap.metadata.hasPendingWrites) return;
        if (writeInFlightRef.current || queuedWriteRef.current || loadPendingCloudSync(user.uid)) {
          return;
        }
        if (rawData.lastDeviceId === deviceIdRef.current && remoteVersion <= cloudVersionRef.current) {
          return;
        }
        if (remoteVersion > 0 && remoteVersion <= cloudVersionRef.current) {
          return;
        }

        cloudVersionRef.current = Math.max(cloudVersionRef.current, remoteVersion);
        const hydratedRemote = hydrateStoreState(
          rawData as Partial<StoreState>,
          user,
          latestStateRef.current
        );
        latestStateRef.current = hydratedRemote;
        setStateRaw(hydratedRemote);
        try {
          localStorage.setItem(getStorageKey(user.uid), JSON.stringify(hydratedRemote));
        } catch {
          // Ignore
        }
      },
      (err) => {
        console.error('[Firestore Snapshot Error]', err);
        cloudLoadedRef.current = true;
        setCloudReady(true);
        setCloudSyncStatus('error');
        setCloudSyncError(
          err instanceof Error ? err.message : 'Error conectando con Firestore.'
        );
      }
    );
    return () => {
      unsub();
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [user?.uid, enqueueCloudWrite, drainCloudWriteQueue]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      if (queuedWriteRef.current || loadPendingCloudSync(userRef.current?.uid)) {
        retryCloudSync();
      }
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [retryCloudSync]);

  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.theme === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
    }
  }, [state.settings.theme]);

  const makeAudit = (
    prev: StoreState,
    action: string,
    module: string
  ): AuditLog[] => [
    {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      user_name: prev.settings.userName,
      role: prev.settings.userRole,
      action,
      module,
      created_at: new Date().toISOString(),
    },
    ...prev.auditLogs.slice(0, 99),
  ];

  const addAuditLog = (action: string, module: string) => {
    setState((prev) => ({ ...prev, auditLogs: makeAudit(prev, action, module) }));
  };

  const updateSettings = (partial: Partial<AppSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...partial },
      auditLogs: makeAudit(prev, 'Actualizó configuración del sistema', 'Configuración'),
    }));
  };

  const refreshExchangeRate = useCallback(async () => {
    setIsFetchingRate(true);
    try {
      const result = await fetchUsdToCopRate();
      // Actualizar tasa TRM solo en memoria local sin disparar escrituras innecesarias a Firestore
      const prev = latestStateRef.current;
      const next: StoreState = {
        ...prev,
        settings: {
          ...prev.settings,
          exchangeRateCopPerUsd: result.rate,
          lastRateSource: result.source,
          lastRateUpdatedAt: result.updatedAt,
        },
      };
      latestStateRef.current = next;
      setStateRaw(next);
    } catch {
      // Conservar tasa actual
    } finally {
      setIsFetchingRate(false);
    }
  }, []);

  useEffect(() => {
    if (!state.settings.autoSyncUsdRate) return;
    refreshExchangeRate();
    const interval = setInterval(refreshExchangeRate, 30 * 60 * 1000);
    return () => clearInterval(interval);
  }, [state.settings.autoSyncUsdRate, refreshExchangeRate]);

  const resetDemoData = () => {
    if (!canManageSecurity(state.settings.userRole)) return;
    const fresh = createInitialStateForUser(user);
    try {
      localStorage.removeItem(getStorageKey(user?.uid));
      clearPendingCloudSync(user?.uid);
      localStorage.removeItem(getAutoSnapshotsKey(user?.uid));
      localStorage.removeItem('insignia_erp_pos_draft_v1');
      localStorage.removeItem('insignia_erp_pos_drafts_list_v1');
    } catch {
      // Ignore
    }
    setAutoSnapshots([]);
    lastAutoSnapTimeRef.current = 0;
    setState(fresh);
  };

  /**
   * Validación centralizada de cierre contable mensual para TODA operación que afecte
   * cuentas, ingresos, costos, gastos, aportes, transferencias, compras, mermas o utilidades.
   */
  const assertOpenPeriod = (
    actionLabel: string,
    targetDateIso?: string
  ): { ok: boolean; error?: string } => {
    const closed = state.settings.closedPeriods || [];
    if (closed.length === 0) return { ok: true };
    const currentPeriod = getLocalDateIso().slice(0, 7);
    if (closed.includes(currentPeriod)) {
      return {
        ok: false,
        error: `El período contable ${currentPeriod} está cerrado. No se puede ${actionLabel} hasta reabrir el período en Finanzas.`,
      };
    }
    if (targetDateIso) {
      const targetPeriod = targetDateIso.slice(0, 7);
      if (closed.includes(targetPeriod)) {
        return {
          ok: false,
          error: `El período contable ${targetPeriod} está cerrado. No se puede ${actionLabel} sobre un mes cerrado.`,
        };
      }
    }
    return { ok: true };
  };

  const addCategory = (cat: Omit<Category, 'id'>) => {
    const newCat: Category = { ...cat, id: `cat-${Date.now()}` };
    setState((prev) => ({
      ...prev,
      categories: [...prev.categories, newCat],
      auditLogs: makeAudit(prev, `Creó categoría "${cat.name}"`, 'Inventario'),
    }));
  };

  const addProduct = (prod: Omit<Product, 'id'>): Product => {
    const now = new Date().toISOString();
    const initialLotName = prod.lot?.trim() || 'Inicial';
    const initialLots: ProductLot[] =
      prod.lots && prod.lots.length > 0
        ? prod.lots
        : prod.colorVariants && prod.colorVariants.length > 0
        ? prod.colorVariants
            .filter((cv) => cv.quantity > 0)
            .map((cv, i) => ({
              id: `lot-${Date.now()}-${i}`,
              lot: initialLotName,
              color: cv.color,
              quantity: cv.quantity,
              unit_cost: prod.cost_price,
              created_at: now,
            }))
        : prod.stock_current > 0
        ? [
            {
              id: `lot-${Date.now()}-0`,
              lot: initialLotName,
              color: prod.color || 'Estándar',
              quantity: prod.stock_current,
              unit_cost: prod.cost_price,
              created_at: now,
            },
          ]
        : [];

    const newProd: Product = {
      ...prod,
      id: `prod-${Date.now()}`,
      lot: initialLotName,
      lots: initialLots,
    };
    setState((prev) => ({
      ...prev,
      products: [newProd, ...prev.products],
      auditLogs: makeAudit(prev, `Creó producto ${prod.sku} (${prod.name})`, 'Inventario'),
    }));
    return newProd;
  };

  const updateProduct = (id: string, partial: Partial<Product>) => {
    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) => (p.id === id ? { ...p, ...partial } : p)),
    }));
  };

  const importProductsBulk = (
    items: Omit<Product, 'id'>[]
  ): { ok: boolean; added: number; error?: string } => {
    if (!canManageInventory(state.settings.userRole)) {
      return { ok: false, added: 0, error: 'Tu rol no tiene permiso para importar inventario.' };
    }
    if (items.length === 0) {
      return { ok: false, added: 0, error: 'No hay productos válidos para importar.' };
    }
    const now = new Date().toISOString();
    const baseTs = Date.now();
    const built: Product[] = items.map((prod, idx) => {
      const initialLotName = prod.lot?.trim() || 'Inicial';
      const initialLots: ProductLot[] =
        prod.colorVariants && prod.colorVariants.length > 0
          ? prod.colorVariants
              .filter((cv) => cv.quantity > 0)
              .map((cv, cIdx) => ({
                id: `lot-${baseTs}-${idx}-${cIdx}`,
                lot: initialLotName,
                color: cv.color,
                quantity: cv.quantity,
                unit_cost: prod.cost_price,
                created_at: now,
              }))
          : prod.stock_current > 0
          ? [
              {
                id: `lot-${baseTs}-${idx}-0`,
                lot: initialLotName,
                color: prod.color || 'Estándar',
                quantity: prod.stock_current,
                unit_cost: prod.cost_price,
                created_at: now,
              },
            ]
          : [];
      return {
        ...prod,
        id: `prod-${baseTs}-${idx}`,
        lot: initialLotName,
        lots: initialLots,
      };
    });

    setState((prev) => ({
      ...prev,
      products: [...built, ...prev.products],
      auditLogs: makeAudit(
        prev,
        `Importó masivamente ${built.length} producto(s) desde CSV/Excel`,
        'Inventario'
      ),
    }));
    return { ok: true, added: built.length };
  };

  const recordMovement = (
    productId: string,
    type: InventoryMovementType,
    quantity: number,
    notes: string,
    color?: string
  ): { ok: boolean; error?: string } => {
    if (!navigator.onLine) {
      return {
        ok: false,
        error: 'Sin conexión: no se pueden confirmar movimientos de inventario offline.',
      };
    }
    if (type === 'OUT_WASTE_MERMA') {
      const periodCheck = assertOpenPeriod('registrar mermas');
      if (!periodCheck.ok) return periodCheck;
    }
    const prod = state.products.find((p) => p.id === productId);
    if (!prod) return { ok: false, error: 'Producto no encontrado' };

    const delta =
      type === 'IN_PURCHASE'
        ? Math.abs(quantity)
        : type === 'ADJUSTMENT'
        ? quantity
        : -Math.abs(quantity);

    if (prod.stock_current + delta < 0) {
      return { ok: false, error: 'No se permiten existencias negativas en inventario.' };
    }

    const { resolved: resolvedColor, requiredMissing } = resolveVariantColor(prod, color);
    if (delta < 0 && prod.colorVariants && prod.colorVariants.length > 0) {
      if (requiredMissing || !resolvedColor) {
        return {
          ok: false,
          error: `Selecciona el color de "${prod.name}" para descontar la merma/salida correctamente.`,
        };
      }
      const cv = prod.colorVariants.find(
        (c) => c.color.toLowerCase() === resolvedColor.toLowerCase()
      );
      if (!cv || cv.quantity + delta < 0) {
        return {
          ok: false,
          error: `Stock insuficiente en color ${resolvedColor} (disponible: ${cv?.quantity ?? 0}).`,
        };
      }
    }

    const mov: InventoryMovement = {
      id: `mov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      product_id: productId,
      type,
      quantity,
      notes: `${notes}${resolvedColor ? ` · Color: ${resolvedColor}` : ''}`,
      created_at: new Date().toISOString(),
    };

    const lossAmount =
      type === 'OUT_WASTE_MERMA' ? Math.abs(quantity) * (prod.cost_price || 0) : 0;

    setState((prev) => ({
      ...prev,
      movements: [mov, ...prev.movements],
      products: prev.products.map((p) => {
        if (p.id !== productId) return p;
        const nextVariants =
          p.colorVariants && resolvedColor
            ? p.colorVariants.map((cv) =>
                cv.color.toLowerCase() === resolvedColor.toLowerCase()
                  ? { ...cv, quantity: Math.max(0, cv.quantity + delta) }
                  : cv
              )
            : p.colorVariants;
        return { ...p, stock_current: p.stock_current + delta, colorVariants: nextVariants };
      }),
      ledger:
        lossAmount > 0
          ? [
              {
                id: `ldg-merma-${Date.now()}`,
                date: new Date().toISOString(),
                description: `Merma ${prod.sku}${resolvedColor ? ` (${resolvedColor})` : ''}: ${notes}`,
                debit_account: 'Pérdidas por Merma / Desperdicio',
                credit_account: 'Inventario de Mercancía',
                amount: lossAmount,
                category: 'GASTO',
                reference: prod.sku,
              },
              ...prev.ledger,
            ]
          : prev.ledger,
      auditLogs: makeAudit(
        prev,
        `Movimiento ${type} (${quantity}${resolvedColor ? `, ${resolvedColor}` : ''}) en ${prod.sku}`,
        'Inventario'
      ),
    }));
    return { ok: true };
  };

  const updateProductLotCost = (productId: string, lotId: string, newUnitCost: number) => {
    const cleanCost = Math.max(0, Number(newUnitCost) || 0);
    setState((prev) => ({
      ...prev,
      products: prev.products.map((p) => {
        if (p.id !== productId || !p.lots) return p;
        const nextLots = p.lots.map((l) =>
          l.id === lotId ? { ...l, unit_cost: cleanCost } : l
        );
        const totalQty = nextLots.reduce((s, l) => s + Math.max(0, l.quantity), 0);
        const totalVal = nextLots.reduce((s, l) => s + Math.max(0, l.quantity) * l.unit_cost, 0);
        const weighted =
          totalQty > 0 ? Math.round((totalVal / totalQty) * 100) / 100 : p.cost_price;
        return { ...p, lots: nextLots, cost_price: weighted };
      }),
      auditLogs: makeAudit(
        prev,
        `Actualizó costo de lote (${cleanCost}) y recalculó promedio ponderado`,
        'Inventario'
      ),
    }));
  };

  const recalculateLegacyInventoryCosts = (): { updatedCount: number } => {
    const { products: nextProducts, updatedCount } = recalculateProductsFromHistory(
      state.products,
      state.purchaseOrders,
      state.orders,
      state.movements
    );
    setState((prev) => ({
      ...prev,
      products: nextProducts,
      auditLogs: makeAudit(
        prev,
        `Recalculó costo promedio ponderado en inventario (${updatedCount} productos actualizados)`,
        'Inventario'
      ),
    }));
    return { updatedCount };
  };

  const createOrder = (
    orderData: Omit<Order, 'id' | 'folio' | 'created_at'>
  ): { ok: boolean; order?: Order; error?: string } => {
    if (!navigator.onLine) {
      return {
        ok: false,
        error: 'Sin conexión: no se pueden confirmar ventas u operaciones de inventario offline.',
      };
    }

    if (orderData.status !== 'COTIZACION' || orderData.paid_amount > 0) {
      const periodCheck = assertOpenPeriod('registrar ventas o anticipos');
      if (!periodCheck.ok) return periodCheck;
    }

    const currentState = latestStateRef.current;
    // Validar existencias totales y por variante de color (y auto-seleccionar color único)
    const stockCheck = validateOrderItemsStock(orderData.items, currentState.products);
    if (!stockCheck.ok || !stockCheck.normalizedItems) {
      return { ok: false, error: stockCheck.error || 'Error validando existencias.' };
    }

    const baseOrdersCount = currentState.orders.length;
    const id = `ord-${Date.now()}`;
    const folio = `INS-${1050 + baseOrdersCount}`;
    const cleanOrderData = { ...orderData };
    if (!cleanOrderData.campaign_id) delete cleanOrderData.campaign_id;
    if (!cleanOrderData.delivery_date) delete cleanOrderData.delivery_date;

    const newOrder: Order = {
      ...cleanOrderData,
      id,
      folio,
      created_at: new Date().toISOString(),
      items: stockCheck.normalizedItems.map((it, idx) => ({
        ...it,
        id: `oi-${Date.now()}-${idx}`,
        order_id: id,
      })),
    };

    const newMovements: InventoryMovement[] = newOrder.items.map((it, idx) => ({
      id: `mov-${Date.now()}-${idx}`,
      product_id: it.product_id,
      type: newOrder.status === 'COTIZACION' ? 'RESERVATION' : 'OUT_SALE',
      quantity: it.quantity,
      notes: `${newOrder.status === 'COTIZACION' ? 'Reserva' : 'Venta'} ${folio}${
        it.selected_color ? ` · Color: ${it.selected_color}` : ''
      }`,
      created_at: new Date().toISOString(),
    }));

    const accountId =
      newOrder.payment_method === 'EFECTIVO' ? 'acc-caja' : 'acc-banco';

    setState((prev) => {
      const baseState = prev;
      const updatedProducts = baseState.products.map((p) => {
        const orderItemsForProd = newOrder.items.filter((it) => it.product_id === p.id);
        const qty = orderItemsForProd.reduce((acc, it) => acc + it.quantity, 0);
        if (qty === 0) return p;
        const updatedVariants = p.colorVariants?.map((cv) => {
          const soldColorQty = orderItemsForProd
            .filter((it) => it.selected_color?.toLowerCase() === cv.color.toLowerCase())
            .reduce((acc, it) => acc + it.quantity, 0);
          return soldColorQty > 0
            ? { ...cv, quantity: Math.max(0, cv.quantity - soldColorQty) }
            : cv;
        });
        return newOrder.status === 'COTIZACION'
          ? { ...p, stock_reserved: p.stock_reserved + qty }
          : {
              ...p,
              stock_current: Math.max(0, p.stock_current - qty),
              colorVariants: updatedVariants,
            };
      });

      const targetAcc = baseState.accounts.find((a) => a.id === accountId);
      const updatedAccounts =
        newOrder.paid_amount > 0
          ? baseState.accounts.map((a) =>
              a.id === accountId ? { ...a, balance: a.balance + newOrder.paid_amount } : a
            )
          : baseState.accounts;

      const newLedger: LedgerEntry[] =
        newOrder.paid_amount > 0
          ? [
              {
                id: `ldg-${Date.now()}`,
                date: new Date().toISOString(),
                description:
                  newOrder.paid_amount >= newOrder.total_amount
                    ? `Ingreso por venta ${folio}`
                    : `Anticipo recibido pedido ${folio}`,
                debit_account: targetAcc?.name || 'Caja / Banco',
                credit_account:
                  newOrder.paid_amount >= newOrder.total_amount
                    ? 'Ingresos por Ventas'
                    : 'Anticipos de Clientes (Pasivo)',
                amount: newOrder.paid_amount,
                category:
                  newOrder.paid_amount >= newOrder.total_amount ? 'VENTA' : 'ANTICIPO',
                reference: folio,
              },
              ...baseState.ledger,
            ]
          : baseState.ledger;

      const nextState: StoreState = {
        ...baseState,
        orders: [newOrder, ...baseState.orders],
        movements: [...newMovements, ...baseState.movements],
        products: updatedProducts,
        accounts: updatedAccounts,
        ledger: newLedger,
        campaigns:
          newOrder.campaign_id && newOrder.status !== 'COTIZACION'
            ? baseState.campaigns.map((c) =>
                c.id === newOrder.campaign_id
                  ? {
                      ...c,
                      sales_count: c.sales_count + 1,
                      revenue_generated: c.revenue_generated + newOrder.total_amount,
                    }
                  : c
              )
            : baseState.campaigns,
        auditLogs: makeAudit(baseState, `Creó pedido ${folio} (${newOrder.status})`, 'Ventas'),
      };

      // Escribir inmediatamente en localStorage para minimizar ventana de carrera entre pestañas
      try {
        localStorage.setItem(getStorageKey(user?.uid), JSON.stringify(nextState));
      } catch {
        // Ignorar
      }
      return nextState;
    });

    return { ok: true, order: newOrder };
  };

  const updateOrderStatus = (orderId: string, status: OrderStatus) => {
    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => (o.id === orderId ? { ...o, status } : o)),
      auditLogs: makeAudit(prev, `Cambió estado de pedido a ${status}`, 'Producción'),
    }));
  };

  const updateOrderProduction = (
    orderId: string,
    partial: Partial<
      Pick<Order, 'client_approved' | 'design_minutes' | 'production_minutes' | 'status' | 'delivery_date'>
    >
  ) => {
    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) => (o.id === orderId ? { ...o, ...partial } : o)),
    }));
  };

  const cancelOrder = (
    orderId: string,
    reason: string,
    inventoryResolution: 'RESTOCK' | 'WASTE',
    refundPayment: boolean,
    refundAmountOverride?: number
  ): { ok: boolean; error?: string } => {
    if (!canManageSales(state.settings.userRole) && !canReverseAccounting(state.settings.userRole)) {
      return { ok: false, error: 'Tu rol no tiene permiso para cancelar pedidos.' };
    }
    if (!navigator.onLine) {
      return { ok: false, error: 'Sin conexión: no se puede cancelar pedidos offline.' };
    }
    const target = state.orders.find((o) => o.id === orderId);
    if (!target || target.status === 'CANCELADO') {
      return { ok: false, error: 'El pedido no existe o ya está cancelado.' };
    }
    const periodCheck = assertOpenPeriod('cancelar este pedido', target.created_at);
    if (!periodCheck.ok) return periodCheck;
    const wasQuote = target.status === 'COTIZACION';

    setState((prev) => {
      const updatedProducts = prev.products.map((p) => {
        const itemsForProd = target.items.filter((it) => it.product_id === p.id);
        const qty = itemsForProd.reduce((a, it) => a + it.quantity, 0);
        if (qty === 0) return p;

        if (wasQuote) {
          return { ...p, stock_reserved: Math.max(0, p.stock_reserved - qty) };
        }
        if (inventoryResolution === 'RESTOCK') {
          const updatedVariants = p.colorVariants?.map((cv) => {
            const retColorQty = itemsForProd
              .filter((it) => it.selected_color === cv.color)
              .reduce((a, it) => a + it.quantity, 0);
            return retColorQty > 0 ? { ...cv, quantity: cv.quantity + retColorQty } : cv;
          });
          return {
            ...p,
            stock_current: p.stock_current + qty,
            colorVariants: updatedVariants,
          };
        }
        return p;
      });

      const invMovs: InventoryMovement[] =
        !wasQuote && inventoryResolution === 'WASTE'
          ? target.items.map((it, idx) => ({
              id: `mov-canc-w-${Date.now()}-${idx}`,
              product_id: it.product_id,
              type: 'OUT_WASTE_MERMA',
              quantity: it.quantity,
              notes: `Cancelación como merma ${target.folio}: ${reason}`,
              created_at: new Date().toISOString(),
            }))
          : !wasQuote && inventoryResolution === 'RESTOCK'
          ? target.items.map((it, idx) => ({
              id: `mov-canc-r-${Date.now()}-${idx}`,
              product_id: it.product_id,
              type: 'ADJUSTMENT',
              quantity: it.quantity,
              notes: `Reintegro por cancelación ${target.folio}: ${reason}`,
              created_at: new Date().toISOString(),
            }))
          : [];

      const refundAmt = refundPayment
        ? Math.min(
            target.paid_amount,
            Math.max(0, refundAmountOverride ?? target.paid_amount)
          )
        : 0;
      const accountId = target.payment_method === 'EFECTIVO' ? 'acc-caja' : 'acc-banco';
      const accName = prev.accounts.find((a) => a.id === accountId)?.name || 'Banco';

      const updatedAccounts =
        refundAmt > 0
          ? prev.accounts.map((a) =>
              a.id === accountId ? { ...a, balance: Math.max(0, a.balance - refundAmt) } : a
            )
          : prev.accounts;

      const newLedgerEntries: LedgerEntry[] = [];
      if (refundAmt > 0) {
        newLedgerEntries.push({
          id: `ldg-ref-${Date.now()}`,
          date: new Date().toISOString(),
          description: `Reembolso por cancelación ${target.folio}: ${reason}`,
          debit_account: 'Devoluciones / Anticipos Clientes',
          credit_account: accName,
          amount: refundAmt,
          category: 'GASTO',
          reference: target.folio,
        });
      }

      return {
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: 'CANCELADO',
                cancellation_reason: reason,
                paid_amount: Math.max(0, o.paid_amount - refundAmt),
              }
            : o
        ),
        products: updatedProducts,
        movements: [...invMovs, ...prev.movements],
        accounts: updatedAccounts,
        ledger: [...newLedgerEntries, ...prev.ledger],
        auditLogs: makeAudit(
          prev,
          `Canceló ${target.folio} (${inventoryResolution}, ${refundPayment ? 'Reembolso' : 'Sin reembolso'}): ${reason}`,
          'Ventas'
        ),
      };
    });
    return { ok: true };
  };

  const addOrderPayment = (
    orderId: string,
    amount: number,
    accountIdOverride?: string
  ): { ok: boolean; error?: string } => {
    if (!navigator.onLine) {
      return { ok: false, error: 'Sin conexión: no se pueden registrar pagos offline.' };
    }
    if (amount <= 0) return { ok: false, error: 'El monto del pago debe ser mayor a 0.' };
    const existing = state.orders.find((o) => o.id === orderId);
    if (!existing) return { ok: false, error: 'Pedido no encontrado.' };
    if (existing.status === 'CANCELADO') {
      return { ok: false, error: 'No se pueden registrar pagos sobre un pedido cancelado.' };
    }
    if (existing.status === 'COTIZACION') {
      return { ok: false, error: 'Convierte la cotización en pedido antes de liquidar el saldo.' };
    }
    const periodCheck = assertOpenPeriod('registrar abonos o pagos');
    if (!periodCheck.ok) return periodCheck;

    setState((prev) => {
      const target = prev.orders.find((o) => o.id === orderId);
      if (!target || target.status === 'CANCELADO' || target.status === 'COTIZACION') return prev;
      const applied = Math.min(target.total_amount - target.paid_amount, amount);
      if (applied <= 0) return prev;
      const accountId =
        accountIdOverride ||
        (target.payment_method === 'EFECTIVO' ? 'acc-caja' : 'acc-banco');
      const accName = prev.accounts.find((a) => a.id === accountId)?.name || 'Banco';

      return {
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId ? { ...o, paid_amount: o.paid_amount + applied } : o
        ),
        accounts: prev.accounts.map((a) =>
          a.id === accountId ? { ...a, balance: a.balance + applied } : a
        ),
        ledger: [
          {
            id: `ldg-${Date.now()}`,
            date: new Date().toISOString(),
            description: `Abono recibido pedido ${target.folio}`,
            debit_account: accName,
            credit_account: 'Cuentas por Cobrar / Ventas',
            amount: applied,
            category: 'VENTA',
            reference: target.folio,
          },
          ...prev.ledger,
        ],
        auditLogs: makeAudit(prev, `Registró abono de $${applied} en ${target.folio}`, 'Ventas'),
      };
    });
    return { ok: true };
  };

  const reverseLedgerEntry = (
    entryId: string,
    reason: string
  ): { ok: boolean; error?: string } => {
    if (!canReverseAccounting(state.settings.userRole)) {
      return {
        ok: false,
        error: `Permiso denegado: el rol "${state.settings.userRole}" no puede revertir asientos contables.`,
      };
    }
    if (!navigator.onLine) {
      return { ok: false, error: 'Sin conexión: no se pueden revertir asientos offline.' };
    }
    const target = state.ledger.find((l) => l.id === entryId);
    if (!target) return { ok: false, error: 'Asiento no encontrado.' };
    if (target.reversed || target.category === 'REVERSION') {
      return { ok: false, error: 'Este asiento ya fue revertido o es una reversión.' };
    }
    const periodCheck = assertOpenPeriod('revertir asientos contables', target.date);
    if (!periodCheck.ok) return periodCheck;

    // Validación previa si es reversión de COMPRA: no permitir stock negativo si ya se vendió
    const matchedPo =
      target.category === 'COMPRA'
        ? state.purchaseOrders.find((po) => po.folio === target.reference && !po.reversed)
        : undefined;
    if (matchedPo) {
      for (const it of matchedPo.items) {
        const prod = state.products.find((p) => p.id === it.product_id);
        if (!prod || prod.stock_current < it.quantity) {
          return {
            ok: false,
            error: `No se puede revertir la compra ${matchedPo.folio}: parte del stock de "${prod?.name || it.product_id}" ya fue vendido o dado de baja.`,
          };
        }
        if (it.color && prod.colorVariants) {
          const cv = prod.colorVariants.find(
            (c) => c.color.toLowerCase() === it.color!.toLowerCase()
          );
          if (cv && cv.quantity < it.quantity) {
            return {
              ok: false,
              error: `No se puede revertir la compra ${matchedPo.folio}: el color ${cv.color} de "${prod.name}" solo tiene ${cv.quantity} uds disponibles (se requieren ${it.quantity}).`,
            };
          }
        }
      }
    }

    setState((prev) => {
      const updatedAccounts = prev.accounts.map((a) => {
        if (a.name === target.debit_account) {
          return { ...a, balance: Math.max(0, a.balance - target.amount) };
        }
        if (a.name === target.credit_account) {
          return { ...a, balance: a.balance + target.amount };
        }
        return a;
      });

      // 1. Reversión de distribución de utilidades (fondos)
      const updatedFunds =
        target.category === 'UTILIDAD'
          ? prev.funds.map((f) => {
              const alloc = target.breakdown?.find((b) => b.fund_id === f.id);
              const sub = alloc ? alloc.amount : Math.round((target.amount * f.percentage) / 100);
              return { ...f, balance: Math.max(0, f.balance - sub) };
            })
          : prev.funds;

      // 2. Reversión de gastos operativos (excluye gasto de rentabilidad conservando registro marcado)
      const updatedExpenses =
        target.category === 'GASTO'
          ? prev.expenses.map((ex) =>
              ex.id.toUpperCase() === target.reference.toUpperCase()
                ? { ...ex, reversed: true }
                : ex
            )
          : prev.expenses;

      // 3. Reversión de anticipos / pagos sobre pedidos (actualiza cartera por cobrar)
      const updatedOrders =
        target.category === 'ANTICIPO' || target.category === 'VENTA'
          ? prev.orders.map((o) =>
              o.folio === target.reference
                ? { ...o, paid_amount: Math.max(0, o.paid_amount - target.amount) }
                : o
            )
          : prev.orders;

      // 4. Reversión de inyección de capital personal
      const updatedSettings =
        target.category === 'CAPITAL' && target.reference === 'CAP-INJ'
          ? {
              ...prev.settings,
              initialCapitalCop: Math.max(0, prev.settings.initialCapitalCop - target.amount),
            }
          : prev.settings;

      // 5. Reversión de compras (descuenta stock, colores, lotes y recalcula promedio ponderado)
      let updatedProducts = prev.products;
      let updatedMovements = prev.movements;
      const updatedPOs = matchedPo
        ? prev.purchaseOrders.map((po) =>
            po.id === matchedPo.id
              ? { ...po, status: 'ANULADA' as const, reversed: true }
              : po
          )
        : prev.purchaseOrders;

      if (matchedPo) {
        const poRevMovs: InventoryMovement[] = matchedPo.items.map((it, idx) => ({
          id: `mov-rev-po-${Date.now()}-${idx}`,
          product_id: it.product_id,
          type: 'ADJUSTMENT',
          quantity: -it.quantity,
          notes: `Reversión compra ${matchedPo.folio}${it.color ? ` · Color: ${it.color}` : ''}${
            it.lot ? ` · Lote: ${it.lot}` : ''
          }: ${reason || 'Ajuste contable'}`,
          created_at: new Date().toISOString(),
        }));
        updatedMovements = [...poRevMovs, ...updatedMovements];

        updatedProducts = updatedProducts.map((p) => {
          const itemsForProd = matchedPo.items.filter((it) => it.product_id === p.id);
          if (itemsForProd.length === 0) return p;

          let nextStock = p.stock_current;
          let nextVariants = p.colorVariants ? [...p.colorVariants] : undefined;
          let nextLots = p.lots ? [...p.lots] : undefined;

          itemsForProd.forEach((it) => {
            nextStock = Math.max(0, nextStock - it.quantity);
            if (it.color && nextVariants) {
              nextVariants = nextVariants.map((cv) =>
                cv.color.toLowerCase() === it.color!.toLowerCase()
                  ? { ...cv, quantity: Math.max(0, cv.quantity - it.quantity) }
                  : cv
              );
            }
            if (nextLots) {
              const targetLotName = it.lot?.trim() || matchedPo.folio;
              const lIdx = nextLots.findIndex(
                (l) =>
                  l.lot === targetLotName &&
                  l.quantity === it.quantity &&
                  (!it.color || l.color.toLowerCase() === it.color.toLowerCase())
              );
              if (lIdx >= 0) {
                nextLots.splice(lIdx, 1);
              }
            }
          });

          const totalLotQty = nextLots ? nextLots.reduce((s, l) => s + l.quantity, 0) : 0;
          const totalLotVal = nextLots
            ? nextLots.reduce((s, l) => s + l.quantity * l.unit_cost, 0)
            : 0;
          const nextCost =
            totalLotQty > 0 ? Math.round((totalLotVal / totalLotQty) * 100) / 100 : p.cost_price;

          return {
            ...p,
            stock_current: nextStock,
            cost_price: nextCost,
            colorVariants: nextVariants,
            lots: nextLots,
          };
        });
      }

      // 6. Reversión de merma (restaura stock físico/color y excluye pérdida de merma)
      if (target.category === 'GASTO' && target.id.startsWith('ldg-merma-')) {
        const prodMatch = prev.products.find((p) => p.sku === target.reference);
        if (prodMatch) {
          const movMatch = prev.movements.find(
            (m) =>
              m.product_id === prodMatch.id &&
              m.type === 'OUT_WASTE_MERMA' &&
              !m.reversed
          );
          if (movMatch) {
            const restoredQty = Math.abs(movMatch.quantity);
            const colorMatch = movMatch.notes.match(/Color:\s*([^·]+)/i)?.[1]?.trim();
            updatedMovements = updatedMovements.map((m) =>
              m.id === movMatch.id ? { ...m, reversed: true } : m
            );
            updatedProducts = updatedProducts.map((p) => {
              if (p.id !== prodMatch.id) return p;
              const nextVariants =
                p.colorVariants && colorMatch
                  ? p.colorVariants.map((cv) =>
                      cv.color.toLowerCase() === colorMatch.toLowerCase()
                        ? { ...cv, quantity: cv.quantity + restoredQty }
                        : cv
                    )
                  : p.colorVariants && p.colorVariants.length === 1
                  ? [{ ...p.colorVariants[0], quantity: p.colorVariants[0].quantity + restoredQty }]
                  : p.colorVariants;
              return {
                ...p,
                stock_current: p.stock_current + restoredQty,
                colorVariants: nextVariants,
              };
            });
          }
        }
      }

      const reversal: LedgerEntry = {
        id: `ldg-rev-${Date.now()}`,
        date: new Date().toISOString(),
        description: `Reversión (${target.reference}): ${reason || target.description}`,
        debit_account: target.credit_account,
        credit_account: target.debit_account,
        amount: target.amount,
        category: 'REVERSION',
        reference: `REV-${target.reference}`,
      };

      return {
        ...prev,
        accounts: updatedAccounts,
        funds: updatedFunds,
        expenses: updatedExpenses,
        orders: updatedOrders,
        purchaseOrders: updatedPOs,
        products: updatedProducts,
        movements: updatedMovements,
        settings: updatedSettings,
        ledger: [
          reversal,
          ...prev.ledger.map((l) => (l.id === entryId ? { ...l, reversed: true } : l)),
        ],
        auditLogs: makeAudit(
          prev,
          `Revirtió asiento ${target.reference} ($${target.amount}): ${reason || 'Ajuste contable'}`,
          'Finanzas'
        ),
      };
    });
    return { ok: true };
  };

  const resolveReconciliationIssue = (
    issue: ReconciliationIssue,
    reason: string,
    mode:
      | 'REFUND'
      | 'KEEP_PENALTY'
      | 'SYNC_COLORS_TO_PHYSICAL'
      | 'SYNC_PHYSICAL_TO_COLORS' = 'REFUND'
  ): { ok: boolean; error?: string } => {
    const isInventoryIssue =
      issue.kind === 'COLOR_MISMATCH' || issue.kind === 'NEGATIVE_STOCK';
    const allowed = isInventoryIssue
      ? canManageInventory(state.settings.userRole) || canReverseAccounting(state.settings.userRole)
      : canReverseAccounting(state.settings.userRole);
    if (!allowed) {
      return { ok: false, error: 'Tu rol no tiene permiso para resolver esta inconsistencia.' };
    }
    if (!navigator.onLine) {
      return { ok: false, error: 'Sin conexión: no se pueden resolver inconsistencias offline.' };
    }
    if (issue.kind === 'CANCELLED_PAID' && issue.targetId) {
      setState((prev) => {
        const ord = prev.orders.find((o) => o.id === issue.targetId);
        if (!ord || ord.paid_amount <= 0) return prev;
        const amt = ord.paid_amount;
        const accId = ord.payment_method === 'EFECTIVO' ? 'acc-caja' : 'acc-banco';
        const accName = prev.accounts.find((a) => a.id === accId)?.name || 'Banco';
        return {
          ...prev,
          orders: prev.orders.map((o) =>
            o.id === ord.id ? { ...o, paid_amount: 0 } : o
          ),
          accounts:
            mode === 'REFUND'
              ? prev.accounts.map((a) =>
                  a.id === accId ? { ...a, balance: Math.max(0, a.balance - amt) } : a
                )
              : prev.accounts,
          ledger: [
            {
              id: `ldg-res-${Date.now()}`,
              date: new Date().toISOString(),
              description:
                mode === 'REFUND'
                  ? `Resolución reembolso ${ord.folio}: ${reason}`
                  : `Retención por cancelación aprobada ${ord.folio}: ${reason}`,
              debit_account:
                mode === 'REFUND' ? 'Devoluciones / Anticipos Clientes' : 'Anticipos Retenidos',
              credit_account: mode === 'REFUND' ? accName : 'Otros Ingresos por Penalidad',
              amount: amt,
              category: 'REVERSION',
              reference: `RES-${ord.folio}`,
            },
            ...prev.ledger,
          ],
          auditLogs: makeAudit(
            prev,
            `Resolvió alerta de ${ord.folio} (${mode}): ${reason}`,
            'Finanzas'
          ),
        };
      });
      return { ok: true };
    }

    if (issue.kind === 'OVER_DISTRIBUTED' && issue.amount && issue.amount > 0) {
      const excess = issue.amount;
      setState((prev) => ({
        ...prev,
        funds: prev.funds.map((f) => ({
          ...f,
          balance: Math.max(0, f.balance - Math.round((excess * f.percentage) / 100)),
        })),
        ledger: [
          {
            id: `ldg-res-dist-${Date.now()}`,
            date: new Date().toISOString(),
            description: `Ajuste de excedente de utilidades distribuidas: ${reason}`,
            debit_account: 'Fondos de Reserva y Reparto',
            credit_account: 'Utilidades Acumuladas',
            amount: -excess,
            category: 'UTILIDAD',
            reference: 'RES-DIST',
          },
          ...prev.ledger,
        ],
        auditLogs: makeAudit(
          prev,
          `Ajustó excedente de distribución ($${excess}): ${reason}`,
          'Finanzas'
        ),
      }));
      return { ok: true };
    }

    if (issue.kind === 'COLOR_MISMATCH' && issue.targetId) {
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => {
          if (p.id !== issue.targetId || !p.colorVariants || p.colorVariants.length === 0) return p;
          if (mode === 'SYNC_PHYSICAL_TO_COLORS') {
            const sum = p.colorVariants.reduce((s, c) => s + Math.max(0, c.quantity), 0);
            return { ...p, stock_current: sum };
          }
          // Default / SYNC_COLORS_TO_PHYSICAL: ajustar colores para igualar stock físico
          const targetTotal = Math.max(0, p.stock_current);
          const nextVariants = p.colorVariants.map((cv) => ({
            ...cv,
            quantity: Math.max(0, cv.quantity),
          }));
          if (nextVariants.length === 1) {
            nextVariants[0].quantity = targetTotal;
          } else {
            let diff = nextVariants.reduce((s, c) => s + c.quantity, 0) - targetTotal;
            while (diff > 0) {
              // Reducir de la variante con mayor stock
              let maxIdx = 0;
              for (let i = 1; i < nextVariants.length; i++) {
                if (nextVariants[i].quantity > nextVariants[maxIdx].quantity) maxIdx = i;
              }
              if (nextVariants[maxIdx].quantity <= 0) break;
              nextVariants[maxIdx].quantity -= 1;
              diff -= 1;
            }
            if (diff < 0) {
              nextVariants[0].quantity += Math.abs(diff);
            }
          }
          return { ...p, colorVariants: nextVariants };
        }),
        auditLogs: makeAudit(
          prev,
          `Concilió stock de colores (${
            mode === 'SYNC_PHYSICAL_TO_COLORS'
              ? 'físico → suma colores'
              : 'colores → stock físico'
          }): ${reason}`,
          'Inventario'
        ),
      }));
      return { ok: true };
    }

    if (issue.kind === 'NEGATIVE_STOCK' && issue.targetId) {
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) =>
          p.id === issue.targetId
            ? {
                ...p,
                stock_current: Math.max(0, p.stock_current),
                colorVariants: p.colorVariants?.map((cv) => ({
                  ...cv,
                  quantity: Math.max(0, cv.quantity),
                })),
              }
            : p
        ),
        auditLogs: makeAudit(prev, `Corrigió stock negativo: ${reason}`, 'Inventario'),
      }));
      return { ok: true };
    }

    return { ok: true };
  };

  const updateEngravingService = (id: string, partial: Partial<EngravingService>) => {
    setState((prev) => ({
      ...prev,
      engravingServices: prev.engravingServices.map((s) =>
        s.id === id ? { ...s, ...partial } : s
      ),
    }));
  };

  const addEngravingService = (srv: Omit<EngravingService, 'id'>) => {
    const newSrv: EngravingService = { ...srv, id: `srv-${Date.now()}` };
    setState((prev) => ({
      ...prev,
      engravingServices: [...prev.engravingServices, newSrv],
      auditLogs: makeAudit(prev, `Agregó servicio de grabado "${srv.name}"`, 'Configuración'),
    }));
  };

  const deleteEngravingService = (id: string) => {
    setState((prev) => ({
      ...prev,
      engravingServices: prev.engravingServices.filter((s) => s.id !== id),
    }));
  };

  const addCustomer = (
    customer: Omit<Customer, 'id' | 'created_at'>
  ): { ok: boolean; customer?: Customer; error?: string } => {
    const cleanPhone = customer.phone.replace(/\D/g, '');
    const cleanEmail = customer.email.trim().toLowerCase();
    const cleanName = customer.name.trim().toLowerCase();

    const duplicate = state.customers.find((c) => {
      const pMatch = cleanPhone.length >= 7 && c.phone.replace(/\D/g, '') === cleanPhone;
      const eMatch = cleanEmail !== '' && c.email.trim().toLowerCase() === cleanEmail;
      const nMatch = cleanName !== '' && c.name.trim().toLowerCase() === cleanName;
      return pMatch || eMatch || nMatch;
    });

    if (duplicate) {
      return {
        ok: false,
        error: `Cliente duplicado: ya existe "${duplicate.name}" con ese nombre, teléfono o correo.`,
      };
    }

    const newCust: Customer = {
      ...customer,
      id: `cli-${Date.now()}`,
      created_at: new Date().toISOString(),
    };
    setState((prev) => ({
      ...prev,
      customers: [newCust, ...prev.customers],
      auditLogs: makeAudit(prev, `Registró cliente ${customer.name}`, 'CRM'),
    }));
    return { ok: true, customer: newCust };
  };

  const addSupplier = (supplier: Omit<Supplier, 'id'>) => {
    const newSup: Supplier = { ...supplier, id: `sup-${Date.now()}` };
    setState((prev) => ({
      ...prev,
      suppliers: [newSup, ...prev.suppliers],
      auditLogs: makeAudit(prev, `Registró proveedor ${supplier.name}`, 'Proveedores'),
    }));
  };

  const createPurchaseOrder = (
    poData: Omit<PurchaseOrder, 'id' | 'folio' | 'created_at' | 'status'>
  ): { ok: boolean; error?: string } => {
    if (!canManageInventory(state.settings.userRole)) {
      return { ok: false, error: 'Tu rol no tiene permiso para registrar compras.' };
    }
    const periodCheck = assertOpenPeriod('registrar compras a proveedores');
    if (!periodCheck.ok) return periodCheck;
    const folio = `OC-2026-0${state.purchaseOrders.length + 1}`;
    const newPo: PurchaseOrder = {
      ...poData,
      id: `po-${Date.now()}`,
      folio,
      status: 'RECIBIDA',
      created_at: new Date().toISOString(),
    };

    const newMovements: InventoryMovement[] = poData.items.map((it, idx) => ({
      id: `mov-po-${Date.now()}-${idx}`,
      product_id: it.product_id,
      type: 'IN_PURCHASE',
      quantity: it.quantity,
      notes: `Compra ${folio}${it.color ? ` · Color: ${it.color}` : ''}${
        it.lot ? ` · Lote: ${it.lot}` : ''
      } · $${it.unit_cost.toLocaleString('es-CO')}/ud`,
      created_at: new Date().toISOString(),
    }));

    setState((prev) => ({
      ...prev,
      purchaseOrders: [newPo, ...prev.purchaseOrders],
      movements: [...newMovements, ...prev.movements],
      products: prev.products.map((p) => {
        const itemsForProd = poData.items.filter((it) => it.product_id === p.id);
        if (itemsForProd.length === 0) return p;

        let currentStock = p.stock_current;
        let currentValue = p.stock_current * p.cost_price;
        let updatedVariants = p.colorVariants ? [...p.colorVariants] : undefined;
        const existingLots: ProductLot[] =
          p.lots && p.lots.length > 0
            ? [...p.lots]
            : p.colorVariants && p.colorVariants.length > 0
            ? p.colorVariants
                .filter((cv) => cv.quantity > 0)
                .map((cv, cIdx) => ({
                  id: `lot-init-${p.id}-${cIdx}`,
                  lot: p.lot || 'Inicial',
                  color: cv.color,
                  quantity: cv.quantity,
                  unit_cost: p.cost_price,
                  created_at: new Date().toISOString(),
                }))
            : p.stock_current > 0
            ? [
                {
                  id: `lot-init-${p.id}`,
                  lot: p.lot || 'Inicial',
                  color: p.color || 'Estándar',
                  quantity: p.stock_current,
                  unit_cost: p.cost_price,
                  created_at: new Date().toISOString(),
                },
              ]
            : [];
        let latestLot = p.lot;

        itemsForProd.forEach((item, idx) => {
          currentStock += item.quantity;
          currentValue += item.quantity * item.unit_cost;
          const lotLabel = item.lot?.trim() || folio;
          latestLot = lotLabel;

          if (item.color && item.color.trim()) {
            const targetColor = item.color.trim();
            const list = updatedVariants ? [...updatedVariants] : [];
            const cIdx = list.findIndex(
              (cv) => cv.color.toLowerCase() === targetColor.toLowerCase()
            );
            if (cIdx >= 0) {
              list[cIdx] = { ...list[cIdx], quantity: list[cIdx].quantity + item.quantity };
            } else {
              list.push({ color: targetColor, quantity: item.quantity });
            }
            updatedVariants = list;
          }

          existingLots.push({
            id: `lot-${Date.now()}-${idx}`,
            lot: lotLabel,
            color: item.color?.trim() || p.color || 'Estándar',
            quantity: item.quantity,
            unit_cost: item.unit_cost,
            created_at: new Date().toISOString(),
          });
        });

        const weightedAvgCost =
          currentStock > 0
            ? Math.round((currentValue / currentStock) * 100) / 100
            : p.cost_price;

        return {
          ...p,
          stock_current: currentStock,
          cost_price: weightedAvgCost,
          supplier_id: p.supplier_id || poData.supplier_id,
          lot: latestLot,
          lots: existingLots,
          colorVariants: updatedVariants,
        };
      }),
      accounts: prev.accounts.map((a) =>
        a.id === 'acc-banco' ? { ...a, balance: Math.max(0, a.balance - poData.total_cost) } : a
      ),
      ledger: [
        {
          id: `ldg-po-${Date.now()}`,
          date: new Date().toISOString(),
          description: `Compra de mercancía ${folio}`,
          debit_account: 'Inventario de Mercancía',
          credit_account: 'Bancolombia Empresarial',
          amount: poData.total_cost,
          category: 'COMPRA',
          reference: folio,
        },
        ...prev.ledger,
      ],
      auditLogs: makeAudit(prev, `Recibió orden de compra ${folio}`, 'Proveedores'),
    }));
    return { ok: true };
  };

  const addExpense = (
    expData: Omit<Expense, 'id' | 'created_at'>
  ): { ok: boolean; error?: string } => {
    if (!canManageFinance(state.settings.userRole)) {
      return { ok: false, error: 'Tu rol no tiene permiso para registrar gastos.' };
    }
    const periodCheck = assertOpenPeriod('registrar gastos operativos');
    if (!periodCheck.ok) return periodCheck;
    const newExp: Expense = {
      ...expData,
      id: `exp-${Date.now()}`,
      created_at: new Date().toISOString(),
    };
    setState((prev) => {
      const acc = prev.accounts.find((a) => a.id === expData.account_id);
      return {
        ...prev,
        expenses: [newExp, ...prev.expenses],
        accounts: prev.accounts.map((a) =>
          a.id === expData.account_id
            ? { ...a, balance: Math.max(0, a.balance - expData.amount) }
            : a
        ),
        ledger: [
          {
            id: `ldg-exp-${Date.now()}`,
            date: new Date().toISOString(),
            description: `Gasto ${expData.category}: ${expData.description}`,
            debit_account: `Gastos ${expData.category}`,
            credit_account: acc?.name || 'Banco / Caja',
            amount: expData.amount,
            category: 'GASTO',
            reference: newExp.id.toUpperCase(),
          },
          ...prev.ledger,
        ],
        auditLogs: makeAudit(prev, `Registró gasto "${expData.description}"`, 'Finanzas'),
      };
    });
    return { ok: true };
  };

  const toggleClosedPeriod = (period: string): { ok: boolean; error?: string } => {
    if (!canDistributeProfit(state.settings.userRole)) {
      return {
        ok: false,
        error: `Permiso denegado: solo Propietario o Contabilidad puede cerrar/reabrir períodos contables.`,
      };
    }
    if (!/^\d{4}-\d{2}$/.test(period)) {
      return { ok: false, error: 'Formato de período inválido (usa AAAA-MM).' };
    }
    const existing = state.settings.closedPeriods || [];
    const isClosed = existing.includes(period);
    const nextPeriods = isClosed
      ? existing.filter((p) => p !== period)
      : [...existing, period].sort();

    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, closedPeriods: nextPeriods },
      auditLogs: makeAudit(
        prev,
        isClosed ? `Reabrió período contable ${period}` : `Cerró período contable ${period}`,
        'Finanzas'
      ),
    }));
    return { ok: true };
  };

  const recordOrderReturnOrWarranty = (params: {
    orderId: string;
    type: 'DEVOLUCION_PARCIAL' | 'GARANTIA';
    amount?: number;
    accountId?: string;
    productId?: string;
    color?: string;
    quantity?: number;
    restock?: boolean;
    reason: string;
  }): { ok: boolean; error?: string } => {
    if (!canManageSales(state.settings.userRole) && !canReverseAccounting(state.settings.userRole)) {
      return { ok: false, error: 'Tu rol no tiene permiso para registrar devoluciones o garantías.' };
    }
    if (!navigator.onLine) {
      return { ok: false, error: 'Sin conexión: no se puede registrar devolución/garantía offline.' };
    }
    const target = state.orders.find((o) => o.id === params.orderId);
    if (!target || target.status === 'CANCELADO' || target.status === 'COTIZACION') {
      return { ok: false, error: 'Solo se pueden registrar devoluciones o garantías en pedidos activos o entregados.' };
    }
    const periodCheck = assertOpenPeriod('registrar devoluciones o garantías', target.created_at);
    if (!periodCheck.ok) return periodCheck;

    const qty = Math.max(0, Number(params.quantity || 0));

    if (params.type === 'DEVOLUCION_PARCIAL') {
      const refundAmt = Math.max(0, Number(params.amount || 0));
      if (refundAmt <= 0 || refundAmt > target.paid_amount) {
        return {
          ok: false,
          error: `El monto a devolver debe ser mayor a $0 y menor o igual a lo pagado ($${target.paid_amount.toLocaleString('es-CO')}).`,
        };
      }
      const accId =
        params.accountId || (target.payment_method === 'EFECTIVO' ? 'acc-caja' : 'acc-banco');
      const accName = state.accounts.find((a) => a.id === accId)?.name || 'Banco';

      const rec: OrderReturnRecord = {
        id: `ret-${Date.now()}`,
        date: new Date().toISOString(),
        type: 'DEVOLUCION_PARCIAL',
        amount: refundAmt,
        product_id: params.productId,
        color: params.color,
        quantity: qty > 0 ? qty : undefined,
        restock: Boolean(params.restock),
        account_id: accId,
        reason: params.reason.trim() || 'Devolución parcial',
      };

      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === target.id
            ? {
                ...o,
                total_amount: Math.max(0, o.total_amount - refundAmt),
                paid_amount: Math.max(0, o.paid_amount - refundAmt),
                returns: [rec, ...(o.returns || [])],
              }
            : o
        ),
        accounts: prev.accounts.map((a) =>
          a.id === accId ? { ...a, balance: Math.max(0, a.balance - refundAmt) } : a
        ),
        products:
          params.restock && params.productId && qty > 0
            ? prev.products.map((p) => {
                if (p.id !== params.productId) return p;
                const nextVariants =
                  p.colorVariants && params.color
                    ? p.colorVariants.map((cv) =>
                        cv.color.toLowerCase() === params.color!.toLowerCase()
                          ? { ...cv, quantity: cv.quantity + qty }
                          : cv
                      )
                    : p.colorVariants && p.colorVariants.length === 1
                    ? [{ ...p.colorVariants[0], quantity: p.colorVariants[0].quantity + qty }]
                    : p.colorVariants;
                return { ...p, stock_current: p.stock_current + qty, colorVariants: nextVariants };
              })
            : prev.products,
        movements:
          params.restock && params.productId && qty > 0
            ? [
                {
                  id: `mov-ret-${Date.now()}`,
                  product_id: params.productId,
                  type: 'ADJUSTMENT',
                  quantity: qty,
                  notes: `Reintegro devolución parcial ${target.folio}${
                    params.color ? ` · Color: ${params.color}` : ''
                  }: ${rec.reason}`,
                  created_at: new Date().toISOString(),
                },
                ...prev.movements,
              ]
            : prev.movements,
        ledger: [
          {
            id: `ldg-ret-${Date.now()}`,
            date: new Date().toISOString(),
            description: `Devolución parcial ${target.folio}: ${rec.reason}`,
            debit_account: 'Devoluciones sobre Ventas',
            credit_account: accName,
            amount: refundAmt,
            category: 'REVERSION',
            reference: `DEV-${target.folio}`,
          },
          ...prev.ledger,
        ],
        auditLogs: makeAudit(
          prev,
          `Registró devolución parcial de $${refundAmt} en ${target.folio}: ${rec.reason}`,
          'Ventas'
        ),
      }));
      return { ok: true };
    }

    // GARANTIA (reposición de producto sin cobro al cliente)
    const repQty = Math.max(1, qty);
    const prodId = params.productId || target.items[0]?.product_id;
    const prod = state.products.find((p) => p.id === prodId);
    if (!prod) return { ok: false, error: 'Selecciona el producto a reponer por garantía.' };
    const { resolved: resolvedColor, requiredMissing } = resolveVariantColor(prod, params.color);
    if (requiredMissing) {
      return { ok: false, error: `Selecciona el color de "${prod.name}" para la reposición por garantía.` };
    }
    if (prod.stock_current < repQty) {
      return { ok: false, error: `Stock insuficiente para garantía de "${prod.name}" (disponible: ${prod.stock_current}).` };
    }
    if (prod.colorVariants && resolvedColor) {
      const cv = prod.colorVariants.find(
        (c) => c.color.toLowerCase() === resolvedColor.toLowerCase()
      );
      if (!cv || cv.quantity < repQty) {
        return {
          ok: false,
          error: `Stock insuficiente en color ${resolvedColor} para garantía (disponible: ${cv?.quantity ?? 0}).`,
        };
      }
    }

    const costLoss = Math.round(repQty * (prod.cost_price || 0) * 100) / 100;
    const rec: OrderReturnRecord = {
      id: `gar-${Date.now()}`,
      date: new Date().toISOString(),
      type: 'GARANTIA',
      amount: costLoss,
      product_id: prod.id,
      color: resolvedColor,
      quantity: repQty,
      reason: params.reason.trim() || 'Reposición por garantía',
    };

    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === target.id ? { ...o, returns: [rec, ...(o.returns || [])] } : o
      ),
      products: prev.products.map((p) => {
        if (p.id !== prod.id) return p;
        const nextVariants =
          p.colorVariants && resolvedColor
            ? p.colorVariants.map((cv) =>
                cv.color.toLowerCase() === resolvedColor.toLowerCase()
                  ? { ...cv, quantity: Math.max(0, cv.quantity - repQty) }
                  : cv
              )
            : p.colorVariants;
        return {
          ...p,
          stock_current: Math.max(0, p.stock_current - repQty),
          colorVariants: nextVariants,
        };
      }),
      movements: [
        {
          id: `mov-gar-${Date.now()}`,
          product_id: prod.id,
          type: 'OUT_WASTE_MERMA',
          quantity: repQty,
          notes: `Garantía ${target.folio}${resolvedColor ? ` · Color: ${resolvedColor}` : ''}: ${rec.reason}`,
          created_at: new Date().toISOString(),
        },
        ...prev.movements,
      ],
      ledger:
        costLoss > 0
          ? [
              {
                id: `ldg-gar-${Date.now()}`,
                date: new Date().toISOString(),
                description: `Costo reposición garantía ${target.folio} (${prod.sku}): ${rec.reason}`,
                debit_account: 'Costos de Garantía / Merma',
                credit_account: 'Inventario de Mercancía',
                amount: costLoss,
                category: 'GASTO',
                reference: `GAR-${target.folio}`,
              },
              ...prev.ledger,
            ]
          : prev.ledger,
      auditLogs: makeAudit(
        prev,
        `Registró garantía (${repQty}x ${prod.sku}${resolvedColor ? ` ${resolvedColor}` : ''}) en ${target.folio}: ${rec.reason}`,
        'Ventas'
      ),
    }));
    return { ok: true };
  };

  const addAsset = (asset: {
    name: string;
    purchase_value: number;
    useful_life_months: number;
  }): { ok: boolean; error?: string } => {
    if (!canManageFinance(state.settings.userRole)) {
      return { ok: false, error: 'Tu rol no tiene permiso para registrar activos.' };
    }
    const periodCheck = assertOpenPeriod('registrar activos fijos');
    if (!periodCheck.ok) return periodCheck;
    const monthly =
      asset.useful_life_months > 0
        ? Math.round(asset.purchase_value / asset.useful_life_months)
        : 0;
    const newAsset: BusinessAsset = {
      id: `ast-${Date.now()}`,
      name: asset.name,
      purchase_value: asset.purchase_value,
      useful_life_months: asset.useful_life_months,
      monthly_depreciation: monthly,
      purchased_at: getLocalDateIso(),
    };
    setState((prev) => ({
      ...prev,
      assets: [newAsset, ...prev.assets],
      auditLogs: makeAudit(prev, `Registró activo "${asset.name}"`, 'Finanzas'),
    }));
    return { ok: true };
  };

  const injectCapital = (
    accountId: string,
    amount: number,
    notes: string
  ): { ok: boolean; error?: string } => {
    if (!canManageFinance(state.settings.userRole)) {
      return { ok: false, error: 'Tu rol no tiene permiso para inyectar capital.' };
    }
    if (!navigator.onLine) {
      return { ok: false, error: 'Sin conexión: no se pueden confirmar aportes de capital offline.' };
    }
    const periodCheck = assertOpenPeriod('registrar aportes de capital');
    if (!periodCheck.ok) return periodCheck;
    if (amount <= 0) {
      return { ok: false, error: 'El monto del aporte debe ser mayor a $0.' };
    }
    setState((prev) => {
      const targetAcc = prev.accounts.find((a) => a.id === accountId);
      if (!targetAcc) return prev;
      return {
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.id === accountId ? { ...a, balance: a.balance + amount } : a
        ),
        settings: {
          ...prev.settings,
          initialCapitalCop: (prev.settings.initialCapitalCop || 0) + amount,
        },
        ledger: [
          {
            id: `ldg-cap-${Date.now()}`,
            date: new Date().toISOString(),
            description: notes || `Inyección de capital personal → ${targetAcc.name}`,
            debit_account: targetAcc.name,
            credit_account: 'Patrimonio / Aporte Capital Personal',
            amount,
            category: 'CAPITAL',
            reference: 'CAP-INJ',
          },
          ...prev.ledger,
        ],
        auditLogs: makeAudit(
          prev,
          `Inyectó capital personal de $${amount} a ${targetAcc.name}`,
          'Finanzas'
        ),
      };
    });
    return { ok: true };
  };

  const transferBetweenAccounts = (
    fromId: string,
    toId: string,
    amount: number,
    notes: string
  ): { ok: boolean; error?: string } => {
    if (!canManageFinance(state.settings.userRole)) {
      return { ok: false, error: 'Tu rol no tiene permiso para transferir entre cuentas.' };
    }
    const periodCheck = assertOpenPeriod('transferir dinero entre cuentas');
    if (!periodCheck.ok) return periodCheck;
    if (fromId === toId || amount <= 0) {
      return { ok: false, error: 'Selecciona dos cuentas distintas y un monto mayor a $0.' };
    }
    const fromAccCheck = state.accounts.find((a) => a.id === fromId);
    if (!fromAccCheck || fromAccCheck.balance < amount) {
      return { ok: false, error: 'Saldo insuficiente en la cuenta origen.' };
    }
    setState((prev) => {
      const fromAcc = prev.accounts.find((a) => a.id === fromId);
      const toAcc = prev.accounts.find((a) => a.id === toId);
      if (!fromAcc || !toAcc || fromAcc.balance < amount) return prev;
      return {
        ...prev,
        accounts: prev.accounts.map((a) => {
          if (a.id === fromId) return { ...a, balance: a.balance - amount };
          if (a.id === toId) return { ...a, balance: a.balance + amount };
          return a;
        }),
        ledger: [
          {
            id: `ldg-tr-${Date.now()}`,
            date: new Date().toISOString(),
            description: notes || `Transferencia ${fromAcc.name} → ${toAcc.name}`,
            debit_account: toAcc.name,
            credit_account: fromAcc.name,
            amount,
            category: 'CAPITAL',
            reference: 'TRF',
          },
          ...prev.ledger,
        ],
        auditLogs: makeAudit(
          prev,
          `Transfirió $${amount} de ${fromAcc.name} a ${toAcc.name}`,
          'Finanzas'
        ),
      };
    });
    return { ok: true };
  };

  const updateFundPercentages = (updates: { id: string; percentage: number }[]): boolean => {
    if (!canDistributeProfit(state.settings.userRole)) return false;
    const sum = updates.reduce((s, u) => s + u.percentage, 0);
    if (Math.round(sum) !== 100) return false;
    setState((prev) => ({
      ...prev,
      funds: prev.funds.map((f) => {
        const found = updates.find((u) => u.id === f.id);
        return found ? { ...f, percentage: found.percentage } : f;
      }),
      auditLogs: makeAudit(prev, 'Actualizó porcentajes de distribución de utilidades', 'Utilidades'),
    }));
    return true;
  };

  const financialMetrics = React.useMemo(
    () =>
      computeFinancialMetrics({
        orders: state.orders,
        products: state.products,
        movements: state.movements,
        expenses: state.expenses,
        assets: state.assets,
        accounts: state.accounts,
        ledger: state.ledger,
        funds: state.funds,
      }),
    [
      state.orders,
      state.products,
      state.movements,
      state.expenses,
      state.assets,
      state.accounts,
      state.ledger,
      state.funds,
    ]
  );

  const distributeProfit = (amount: number): { ok: boolean; error?: string } => {
    if (!canDistributeProfit(state.settings.userRole)) {
      return {
        ok: false,
        error: `Permiso denegado: el rol "${state.settings.userRole}" no puede distribuir utilidades.`,
      };
    }
    if (!navigator.onLine) {
      return {
        ok: false,
        error: 'Sin conexión: no se pueden confirmar operaciones financieras offline.',
      };
    }
    const periodCheck = assertOpenPeriod('distribuir utilidades');
    if (!periodCheck.ok) return periodCheck;
    if (amount <= 0) return { ok: false, error: 'El monto a distribuir debe ser mayor a 0.' };
    if (amount > financialMetrics.eligibleToDistribute) {
      return {
        ok: false,
        error: `No puedes repartir más de la utilidad elegible disponible ($${financialMetrics.eligibleToDistribute.toLocaleString('es-CO')}).`,
      };
    }
    if (amount > financialMetrics.totalCash) {
      return { ok: false, error: 'Liquidez insuficiente en cuentas para distribuir este monto.' };
    }
    const pctSum = state.funds.reduce((s, f) => s + f.percentage, 0);
    if (Math.round(pctSum) !== 100) {
      return { ok: false, error: 'Los fondos deben sumar exactamente 100%.' };
    }

    setState((prev) => {
      const breakdown = prev.funds.map((f) => ({
        fund_id: f.id,
        fund_name: f.name,
        percentage: f.percentage,
        amount: Math.round((amount * f.percentage) / 100),
      }));
      const distCount =
        prev.ledger.filter((l) => l.category === 'UTILIDAD' && l.amount > 0).length + 1;
      return {
        ...prev,
        funds: prev.funds.map((f) => ({
          ...f,
          balance: f.balance + Math.round((amount * f.percentage) / 100),
        })),
        ledger: [
          {
            id: `ldg-dist-${Date.now()}`,
            date: new Date().toISOString(),
            description: `Distribución de utilidades #${distCount} a fondos configurados`,
            debit_account: 'Utilidades Acumuladas',
            credit_account: 'Fondos de Reserva y Reparto',
            amount,
            category: 'UTILIDAD',
            reference: `DIST-${String(distCount).padStart(2, '0')}`,
            breakdown,
          },
          ...prev.ledger,
        ],
        auditLogs: makeAudit(prev, `Distribuyó utilidades #${distCount} por $${amount}`, 'Utilidades'),
      };
    });
    return { ok: true };
  };

  const addCampaign = (camp: Omit<MarketingCampaign, 'id'>) => {
    setState((prev) => ({
      ...prev,
      campaigns: [{ ...camp, id: `cmp-${Date.now()}` }, ...prev.campaigns],
      auditLogs: makeAudit(prev, `Creó campaña "${camp.name}" (${camp.channel})`, 'Marketing'),
    }));
  };

  const addTeamMember = (member: { name: string; email: string; role: UserRole }) => {
    if (!canManageSecurity(state.settings.userRole)) return;
    const newMember: TeamMember = {
      ...member,
      id: `tm-${Date.now()}`,
      active: true,
    };
    setState((prev) => ({
      ...prev,
      teamMembers: [...prev.teamMembers, newMember],
      auditLogs: makeAudit(prev, `Agregó usuario ${member.name} (${member.role})`, 'Seguridad'),
    }));
  };

  const toggleTeamMember = (id: string) => {
    if (!canManageSecurity(state.settings.userRole)) return;
    setState((prev) => ({
      ...prev,
      teamMembers: prev.teamMembers.map((m) =>
        m.id === id ? { ...m, active: !m.active } : m
      ),
    }));
  };

  const convertQuoteToOrder = (orderId: string): { ok: boolean; error?: string } => {
    if (!navigator.onLine) {
      return { ok: false, error: 'Sin conexión: no se puede convertir cotización offline.' };
    }
    const target = state.orders.find((o) => o.id === orderId);
    if (!target || target.status !== 'COTIZACION') {
      return { ok: false, error: 'La orden no es una cotización activa.' };
    }
    const periodCheck = assertOpenPeriod('convertir cotizaciones en pedidos');
    if (!periodCheck.ok) return periodCheck;
    const stockCheck = validateOrderItemsStock(target.items, state.products);
    if (!stockCheck.ok || !stockCheck.normalizedItems) {
      return { ok: false, error: stockCheck.error || 'Stock insuficiente para convertir cotización.' };
    }
    const normalizedItems = stockCheck.normalizedItems;
    setState((prev) => ({
      ...prev,
      orders: prev.orders.map((o) =>
        o.id === orderId ? { ...o, status: 'PENDIENTE_DISENO', items: normalizedItems } : o
      ),
      products: prev.products.map((p) => {
        const itemsForProd = normalizedItems.filter((it) => it.product_id === p.id);
        const qty = itemsForProd.reduce((acc, it) => acc + it.quantity, 0);
        if (qty === 0) return p;
        const updatedVariants = p.colorVariants?.map((cv) => {
          const soldColorQty = itemsForProd
            .filter((it) => it.selected_color?.toLowerCase() === cv.color.toLowerCase())
            .reduce((acc, it) => acc + it.quantity, 0);
          return soldColorQty > 0
            ? { ...cv, quantity: Math.max(0, cv.quantity - soldColorQty) }
            : cv;
        });
        return {
          ...p,
          stock_current: Math.max(0, p.stock_current - qty),
          stock_reserved: Math.max(0, p.stock_reserved - qty),
          colorVariants: updatedVariants,
        };
      }),
      campaigns: target.campaign_id
        ? prev.campaigns.map((c) =>
            c.id === target.campaign_id
              ? {
                  ...c,
                  sales_count: c.sales_count + 1,
                  revenue_generated: c.revenue_generated + target.total_amount,
                }
              : c
          )
        : prev.campaigns,
      auditLogs: makeAudit(prev, `Convirtió cotización ${target.folio} a pedido`, 'Ventas'),
    }));
    return { ok: true };
  };

  const restoreBackup = (backupData: Partial<StoreState>) => {
    if (!canManageSecurity(state.settings.userRole)) return;
    captureSnapshotNow(state, 'Antes de restaurar respaldo JSON');
    setState((prev) => ({
      ...prev,
      categories: backupData.categories ?? prev.categories,
      products: backupData.products ?? prev.products,
      engravingServices: backupData.engravingServices
        ? normalizeEngravingServices(backupData.engravingServices)
        : prev.engravingServices,
      movements: backupData.movements ?? prev.movements,
      customers: backupData.customers ?? prev.customers,
      suppliers: backupData.suppliers ?? prev.suppliers,
      orders: backupData.orders ?? prev.orders,
      purchaseOrders: backupData.purchaseOrders ?? prev.purchaseOrders,
      accounts: backupData.accounts ?? prev.accounts,
      expenses: backupData.expenses ?? prev.expenses,
      assets: backupData.assets ?? prev.assets,
      ledger: backupData.ledger ?? prev.ledger,
      funds: backupData.funds ?? prev.funds,
      campaigns: backupData.campaigns ?? prev.campaigns,
      teamMembers: backupData.teamMembers ?? prev.teamMembers,
      settings: backupData.settings ? { ...prev.settings, ...backupData.settings } : prev.settings,
      auditLogs: makeAudit(
        { ...prev, auditLogs: backupData.auditLogs ?? prev.auditLogs },
        'Restauró copia de seguridad JSON completa',
        'Seguridad'
      ),
    }));
  };

  const restoreAutoSnapshot = (snapshotId: string): { ok: boolean; error?: string } => {
    if (!canManageSecurity(state.settings.userRole)) {
      return { ok: false, error: 'Solo el Propietario puede restaurar puntos automáticos.' };
    }
    const found = autoSnapshots.find((s) => s.id === snapshotId);
    if (!found) {
      return { ok: false, error: 'Punto de restauración no encontrado.' };
    }
    restoreBackup(found.payload);
    return { ok: true };
  };

  return (
    <StoreContext.Provider
      value={{
        ...state,
        isOnline,
        cloudReady,
        cloudSyncStatus,
        cloudSyncError,
        retryCloudSync,
        financialMetrics,
        autoSnapshots,
        createAutoSnapshot,
        restoreAutoSnapshot,
        deleteAutoSnapshot,
        updateSettings,
        refreshExchangeRate,
        isFetchingRate,
        resetDemoData,
        addAuditLog,
        addCategory,
        addProduct,
        importProductsBulk,
        updateProduct,
        recordMovement,
        updateProductLotCost,
        recalculateLegacyInventoryCosts,
        createOrder,
        updateOrderStatus,
        updateOrderProduction,
        addOrderPayment,
        cancelOrder,
        recordOrderReturnOrWarranty,
        reverseLedgerEntry,
        resolveReconciliationIssue,
        updateEngravingService,
        addEngravingService,
        deleteEngravingService,
        addCustomer,
        addSupplier,
        createPurchaseOrder,
        addExpense,
        toggleClosedPeriod,
        addAsset,
        injectCapital,
        transferBetweenAccounts,
        updateFundPercentages,
        distributeProfit,
        addCampaign,
        addTeamMember,
        toggleTeamMember,
        convertQuoteToOrder,
        restoreBackup,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}

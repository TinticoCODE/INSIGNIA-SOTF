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
  LedgerEntry,
  MarketingCampaign,
  Order,
  Product,
  ProfitFund,
  PurchaseOrder,
  Supplier,
} from '../types/erp';

export const DEFAULT_SETTINGS: AppSettings = {
  businessName: 'Insignia Studio',
  businessNit: '',
  businessPhone: '',
  businessEmail: '',
  businessAddress: 'Colombia',
  accentColor: '#8B5CF6',
  userName: 'Propietario',
  userEmail: '',
  userRole: 'Propietario',
  currency: 'COP',
  exchangeRateCopPerUsd: 4200,
  autoSyncUsdRate: true,
  lastRateSource: 'TRM Colombia',
  laserHourlyRateCop: 55000,
  electricityCostPerHourCop: 2800,
  defaultMarginPercent: 45,
  minMarginPercent: 25,
  defaultDepositPercent: 50,
  monthlySalesGoalCop: 0,
  initialCapitalCop: 0,
  cashRegisterOpen: false,
  cashRegisterOpeningAmount: 0,
  theme: 'dark',
};

export const SEED_CATEGORIES: Category[] = [
  {
    id: 'cat-termos-20',
    name: 'Termos 20 oz',
    description: 'Vasos térmicos de acero inoxidable 20 oz para grabado rotatorio',
    color: '#8B5CF6',
  },
  {
    id: 'cat-termos-30',
    name: 'Termos 30 oz',
    description: 'Termos de gran capacidad 30 oz doble pared',
    color: '#3B82F6',
  },
  {
    id: 'cat-accesorios',
    name: 'Accesorios',
    description: 'Tapas herméticas, pitillos metálicos y bases de silicona',
    color: '#22C55E',
  },
  {
    id: 'cat-insumos',
    name: 'Insumos y Empaque',
    description: 'Cajas kraft, papel seda, cinta térmica y spray de marcado',
    color: '#F59E0B',
  },
  {
    id: 'cat-placas',
    name: 'Placas y Llaveros',
    description: 'Catálogo extensible: llaveros de cuero/metal y placas de reconocimiento',
    color: '#EC4899',
  },
];

export const SEED_ENGRAVING_SERVICES: EngravingService[] = [
  {
    id: 'srv-texto',
    name: 'Texto Simple (Grabado Básico Incluido)',
    extra_price: 0,
    estimated_minutes: 6,
    description: 'Incluido en el precio base del producto (nombre o iniciales)',
  },
  {
    id: 'srv-logo',
    name: 'Logotipo Vectorial (1 Cara)',
    extra_price: 22000,
    estimated_minutes: 12,
    description: 'Grabado de logotipo SVG/DXF de alta precisión',
  },
  {
    id: 'srv-doble',
    name: 'Doble Cara (Logo + Nombre)',
    extra_price: 35000,
    estimated_minutes: 18,
    description: 'Personalización frontal y trasera con eje rotatorio',
  },
  {
    id: 'srv-complejo',
    name: 'Diseño 360° / Ilustración Compleja',
    extra_price: 52000,
    estimated_minutes: 28,
    description: 'Envolvente completo en cilindro rotatorio',
  },
];

export const SEED_PRODUCTS: Product[] = [];
export const SEED_CUSTOMERS: Customer[] = [];
export const SEED_SUPPLIERS: Supplier[] = [];
export const SEED_ORDERS: Order[] = [];
export const SEED_MOVEMENTS: InventoryMovement[] = [];
export const SEED_PURCHASE_ORDERS: PurchaseOrder[] = [];
export const SEED_EXPENSES: Expense[] = [];
export const SEED_ASSETS: BusinessAsset[] = [];
export const SEED_LEDGER: LedgerEntry[] = [];
export const SEED_CAMPAIGNS: MarketingCampaign[] = [];
export const SEED_AUDIT_LOGS: AuditLog[] = [];

export const SEED_ACCOUNTS: FinancialAccount[] = [
  { id: 'acc-caja', name: 'Caja Efectivo Taller', type: 'CAJA', balance: 0 },
  { id: 'acc-banco', name: 'Bancolombia Empresarial', type: 'BANCO', balance: 0 },
  { id: 'acc-nequi', name: 'Nequi Negocio', type: 'BILLETERA', balance: 0 },
];

export const SEED_FUNDS: ProfitFund[] = [
  { id: 'fnd-reinv', name: 'Reinversión', percentage: 45, balance: 0, color: '#8B5CF6' },
  { id: 'fnd-personal', name: 'Utilidad Personal', percentage: 25, balance: 0, color: '#22C55E' },
  { id: 'fnd-mant', name: 'Mantenimiento y Reposición', percentage: 10, balance: 0, color: '#3B82F6' },
  { id: 'fnd-pub', name: 'Publicidad', percentage: 10, balance: 0, color: '#F59E0B' },
  { id: 'fnd-ahorro', name: 'Ahorro y Reserva', percentage: 10, balance: 0, color: '#EC4899' },
];

export type Currency = 'COP' | 'USD';

export type NavSection =
  | 'dashboard'
  | 'ventas'
  | 'produccion'
  | 'clientes'
  | 'inventario'
  | 'proveedores'
  | 'finanzas'
  | 'utilidades'
  | 'marketing'
  | 'reportes'
  | 'calculadora'
  | 'punto_equilibrio'
  | 'seguridad'
  | 'configuracion';

export interface Category {
  id: string;
  name: string;
  description: string;
  color: string;
}

export interface ColorVariant {
  color: string;
  quantity: number;
}

export interface ProductLot {
  id: string;
  lot: string;
  color: string;
  quantity: number;
  unit_cost: number;
  created_at: string;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  color?: string;
  colorVariants?: ColorVariant[];
  lot?: string;
  lots?: ProductLot[];
  category_id: string;
  supplier_id?: string;
  cost_price: number;
  base_sale_price: number;
  promo_price?: number;
  wholesale_price?: number;
  stock_current: number;
  stock_reserved: number;
  stock_min: number;
  attributes: Record<string, string | number | boolean>;
}

export interface EngravingService {
  id: string;
  name: string;
  extra_price: number;
  estimated_minutes: number;
  description?: string;
}

export type InventoryMovementType =
  | 'IN_PURCHASE'
  | 'OUT_SALE'
  | 'OUT_WASTE_MERMA'
  | 'ADJUSTMENT'
  | 'RESERVATION';

export interface InventoryMovement {
  id: string;
  product_id: string;
  type: InventoryMovementType;
  quantity: number;
  notes: string;
  created_at: string;
  reversed?: boolean;
}

export type CustomerType = 'NATURAL' | 'EMPRESA';
export type CustomerSegment = 'NUEVO' | 'FRECUENTE' | 'VIP' | 'MAYORISTA' | 'INACTIVO';

export interface Customer {
  id: string;
  name: string;
  type: CustomerType;
  segment: CustomerSegment;
  phone: string;
  email: string;
  address: string;
  notes: string;
  referred_by?: string;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  origin: 'NACIONAL' | 'INTERNACIONAL';
  contact_name: string;
  phone: string;
  email: string;
  lead_time_days: number;
  rating: number;
}

export type OrderStatus =
  | 'COTIZACION'
  | 'PENDIENTE_DISENO'
  | 'DISENO_APROBADO'
  | 'EN_GRABADO'
  | 'CONTROL_CALIDAD'
  | 'LISTO_ENTREGA'
  | 'ENTREGADO'
  | 'CANCELADO';

export type SalesChannel =
  | 'WHATSAPP'
  | 'INSTAGRAM'
  | 'TIKTOK'
  | 'FACEBOOK'
  | 'MOSTRADOR'
  | 'REFERIDO';

export type PaymentMethod = 'EFECTIVO' | 'TRANSFERENCIA' | 'TARJETA';

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  engraving_service_id: string;
  quantity: number;
  unit_price: number;
  product_unit_price?: number;
  engraving_unit_price?: number;
  unit_cost: number;
  engraving_text: string;
  selected_color?: string;
  design_file_ref: string;
  design_version: string;
  notes: string;
}

export interface OrderReturnRecord {
  id: string;
  date: string;
  type: 'DEVOLUCION_PARCIAL' | 'GARANTIA';
  amount: number;
  product_id?: string;
  color?: string;
  quantity?: number;
  restock?: boolean;
  account_id?: string;
  reason: string;
}

export interface Order {
  id: string;
  folio: string;
  customer_id: string;
  status: OrderStatus;
  channel: SalesChannel;
  campaign_id?: string;
  payment_method: PaymentMethod;
  discount_amount: number;
  surcharge_amount: number;
  total_amount: number;
  paid_amount: number;
  delivery_date?: string;
  cancellation_reason?: string;
  returns?: OrderReturnRecord[];
  client_approved: boolean;
  design_minutes: number;
  production_minutes: number;
  created_at: string;
  items: OrderItem[];
}

export interface PurchaseOrderItem {
  product_id: string;
  quantity: number;
  unit_cost: number;
  color?: string;
  lot?: string;
}

export interface PurchaseOrder {
  id: string;
  folio: string;
  supplier_id: string;
  status: 'PENDIENTE' | 'RECIBIDA' | 'ANULADA';
  total_cost: number;
  notes: string;
  created_at: string;
  items: PurchaseOrderItem[];
  reversed?: boolean;
}

export interface FinancialAccount {
  id: string;
  name: string;
  type: 'CAJA' | 'BANCO' | 'BILLETERA';
  balance: number;
}

export interface ProfitDistributionAllocation {
  fund_id: string;
  fund_name: string;
  percentage: number;
  amount: number;
}

export interface LedgerEntry {
  id: string;
  date: string;
  description: string;
  debit_account: string;
  credit_account: string;
  amount: number;
  category: 'VENTA' | 'ANTICIPO' | 'GASTO' | 'COMPRA' | 'CAPITAL' | 'RETIRO' | 'UTILIDAD' | 'REVERSION';
  reference: string;
  reversed?: boolean;
  breakdown?: ProfitDistributionAllocation[];
}

export interface Expense {
  id: string;
  description: string;
  category: 'ARRIENDO' | 'ENERGIA' | 'PUBLICIDAD' | 'MANTENIMIENTO' | 'NOMINA' | 'OTROS';
  amount: number;
  account_id: string;
  recurring: boolean;
  created_at: string;
  reversed?: boolean;
}

export interface BusinessAsset {
  id: string;
  name: string;
  purchase_value: number;
  useful_life_months: number;
  monthly_depreciation: number;
  purchased_at: string;
}

export interface ProfitFund {
  id: string;
  name: string;
  percentage: number;
  balance: number;
  color: string;
}

export interface MarketingCampaign {
  id: string;
  name: string;
  channel: 'TIKTOK' | 'INSTAGRAM' | 'FACEBOOK' | 'WHATSAPP';
  budget: number;
  spent: number;
  leads: number;
  sales_count: number;
  revenue_generated: number;
  active: boolean;
}

export type UserRole =
  | 'Propietario'
  | 'Administrador'
  | 'Vendedor'
  | 'Producción'
  | 'Inventario'
  | 'Contabilidad';

export interface AuditLog {
  id: string;
  user_name: string;
  role: UserRole;
  action: string;
  module: string;
  created_at: string;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
}

export interface AppSettings {
  businessName: string;
  businessNit?: string;
  businessPhone?: string;
  businessEmail?: string;
  businessAddress?: string;
  accentColor?: string;
  userName: string;
  userEmail: string;
  userRole: UserRole;
  currency: Currency;
  exchangeRateCopPerUsd: number;
  autoSyncUsdRate: boolean;
  lastRateSource?: string;
  lastRateUpdatedAt?: string;
  laserHourlyRateCop: number;
  electricityCostPerHourCop: number;
  defaultMarginPercent: number;
  minMarginPercent: number;
  defaultDepositPercent: number;
  monthlySalesGoalCop: number;
  initialCapitalCop: number;
  cashRegisterOpen: boolean;
  cashRegisterOpeningAmount: number;
  closedPeriods?: string[];
  onboardingCompleted?: boolean;
  theme: 'dark' | 'light';
}

import type {
  BusinessAsset,
  Expense,
  FinancialAccount,
  InventoryMovement,
  LedgerEntry,
  Order,
  Product,
  ProfitFund,
} from '../types/erp';

export interface ReconciliationIssue {
  id: string;
  severity: 'error' | 'warning';
  kind: 'NEGATIVE_STOCK' | 'COLOR_MISMATCH' | 'CANCELLED_PAID' | 'FUNDS_PCT' | 'OVER_DISTRIBUTED';
  targetId?: string;
  amount?: number;
  message: string;
}

export interface UnifiedFinancialMetrics {
  recognizedRevenue: number;
  cogs: number;
  grossProfit: number;
  wasteLoss: number;
  totalExpenses: number;
  monthlyDepreciation: number;
  realNetProfit: number;
  realNetMarginPct: number;
  totalCash: number;
  receivables: number;
  collectedRevenue: number;
  distributedTotal: number;
  eligibleToDistribute: number;
  issues: ReconciliationIssue[];
}

/**
 * Motor contable único para Dashboard, Finanzas, Reportes y Distribución de Utilidades.
 * Excluye siempre COTIZACION y CANCELADO de ingresos, costos y utilidades.
 */
export function computeFinancialMetrics(params: {
  orders: Order[];
  products: Product[];
  movements: InventoryMovement[];
  expenses: Expense[];
  assets: BusinessAsset[];
  accounts: FinancialAccount[];
  ledger: LedgerEntry[];
  funds?: ProfitFund[];
}): UnifiedFinancialMetrics {
  const { orders, products, movements, expenses, assets, accounts, ledger, funds = [] } = params;

  const confirmedOrders = orders.filter(
    (o) => o.status !== 'COTIZACION' && o.status !== 'CANCELADO'
  );

  const recognizedRevenue = confirmedOrders.reduce((s, o) => s + o.total_amount, 0);
  const collectedRevenue = confirmedOrders.reduce((s, o) => s + o.paid_amount, 0);
  const receivables = confirmedOrders.reduce(
    (s, o) => s + Math.max(0, o.total_amount - o.paid_amount),
    0
  );

  const cogs = confirmedOrders.reduce(
    (s, o) => s + o.items.reduce((acc, it) => acc + it.unit_cost * it.quantity, 0),
    0
  );

  const wasteLoss = movements
    .filter((m) => m.type === 'OUT_WASTE_MERMA' && !m.reversed)
    .reduce((s, m) => {
      const prod = products.find((p) => p.id === m.product_id);
      return s + Math.abs(m.quantity) * (prod?.cost_price ?? 0);
    }, 0);

  // Excluir gastos revertidos (tanto marcados en expense.reversed como revertidos en el libro diario)
  const reversedExpenseRefs = new Set(
    ledger
      .filter((l) => l.reversed && l.category === 'GASTO')
      .map((l) => l.reference.toUpperCase())
  );
  const totalExpenses = expenses
    .filter((e) => !e.reversed && !reversedExpenseRefs.has(e.id.toUpperCase()))
    .reduce((s, e) => s + e.amount, 0);
  const monthlyDepreciation = assets.reduce((s, a) => s + a.monthly_depreciation, 0);

  const grossProfit = recognizedRevenue - cogs;
  const realNetProfit =
    recognizedRevenue - cogs - wasteLoss - totalExpenses - monthlyDepreciation;
  const realNetMarginPct =
    recognizedRevenue > 0 ? (realNetProfit / recognizedRevenue) * 100 : 0;

  const totalCash = accounts.reduce((s, a) => s + a.balance, 0);

  const distributedTotal = ledger
    .filter((l) => l.category === 'UTILIDAD' && !l.reversed)
    .reduce((s, l) => s + l.amount, 0);

  // Solo se puede repartir utilidad real cobrada que no haya sido distribuida aún y tenga liquidez
  const collectedRatio = recognizedRevenue > 0 ? collectedRevenue / recognizedRevenue : 0;
  const collectedNetProfit = Math.max(0, Math.round(realNetProfit * collectedRatio));
  const eligibleToDistribute = Math.max(
    0,
    Math.min(totalCash, collectedNetProfit - distributedTotal)
  );

  // Conciliación automática de caja, inventario, pedidos y fondos
  const issues: ReconciliationIssue[] = [];

  products.forEach((p) => {
    if (p.stock_current < 0) {
      issues.push({
        id: `neg-${p.id}`,
        severity: 'error',
        kind: 'NEGATIVE_STOCK',
        targetId: p.id,
        message: `Stock negativo detectado en ${p.sku} (${p.stock_current}).`,
      });
    }
    if (p.colorVariants && p.colorVariants.length > 0) {
      const colorSum = p.colorVariants.reduce((s, c) => s + c.quantity, 0);
      if (colorSum !== p.stock_current) {
        issues.push({
          id: `col-${p.id}`,
          severity: 'warning',
          kind: 'COLOR_MISMATCH',
          targetId: p.id,
          message: `Desfase de colores en ${p.sku}: suma colores (${colorSum}) ≠ stock físico (${p.stock_current}).`,
        });
      }
    }
  });

  orders
    .filter((o) => o.status === 'CANCELADO' && o.paid_amount > 0)
    .forEach((o) => {
      issues.push({
        id: `canc-pay-${o.id}`,
        severity: 'warning',
        kind: 'CANCELLED_PAID',
        targetId: o.id,
        amount: o.paid_amount,
        message: `Pedido cancelado ${o.folio} retiene $${o.paid_amount.toLocaleString('es-CO')} sin reembolsar.`,
      });
    });

  if (funds.length > 0) {
    const pctSum = Math.round(funds.reduce((s, f) => s + f.percentage, 0));
    if (pctSum !== 100) {
      issues.push({
        id: 'funds-pct',
        severity: 'error',
        kind: 'FUNDS_PCT',
        message: `Los fondos de distribución suman ${pctSum}% en lugar de 100%.`,
      });
    }
  }

  if (distributedTotal > Math.max(0, collectedNetProfit)) {
    const excess = distributedTotal - Math.max(0, collectedNetProfit);
    issues.push({
      id: 'over-dist',
      severity: 'error',
      kind: 'OVER_DISTRIBUTED',
      amount: excess,
      message: `Se han distribuido $${distributedTotal.toLocaleString('es-CO')} en utilidades, excediendo en $${excess.toLocaleString('es-CO')} la utilidad cobrada actual.`,
    });
  }

  return {
    recognizedRevenue,
    cogs,
    grossProfit,
    wasteLoss,
    totalExpenses,
    monthlyDepreciation,
    realNetProfit,
    realNetMarginPct,
    totalCash,
    receivables,
    collectedRevenue,
    distributedTotal,
    eligibleToDistribute,
    issues,
  };
}

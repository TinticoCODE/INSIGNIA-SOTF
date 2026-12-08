export interface ExchangeRateResult {
  rate: number;
  source: string;
  updatedAt: string;
  isLive: boolean;
}

const TRM_COLOMBIA_URL =
  'https://www.datos.gov.co/resource/32sa-8pi3.json?$limit=1&$order=vigenciahasta%20DESC';
const OPEN_ER_API_URL = 'https://open.er-api.com/v6/latest/USD';

async function fetchWithTimeout(url: string, timeoutMs = 5000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Obtiene el valor actual del dólar (USD -> COP).
 * Prioriza la TRM oficial de Colombia (datos.gov.co) y usa open.er-api.com como respaldo.
 */
export async function fetchUsdToCopRate(): Promise<ExchangeRateResult> {
  // 1. TRM Oficial Colombia (Superfinanciera / datos.gov.co)
  try {
    const res = await fetchWithTimeout(TRM_COLOMBIA_URL, 5000);
    if (res.ok) {
      const data = (await res.json()) as Array<{ valor?: string; vigenciadesde?: string }>;
      const valor = Number(data?.[0]?.valor);
      if (Number.isFinite(valor) && valor > 1000) {
        return {
          rate: Math.round(valor * 100) / 100,
          source: 'TRM Colombia (datos.gov.co)',
          updatedAt: new Date().toISOString(),
          isLive: true,
        };
      }
    }
  } catch {
    // Continuar al proveedor de respaldo
  }

  // 2. Respaldo internacional (ExchangeRate-API)
  const res = await fetchWithTimeout(OPEN_ER_API_URL, 5000);
  if (!res.ok) {
    throw new Error('No se pudo obtener la tasa de cambio');
  }
  const json = (await res.json()) as { rates?: { COP?: number } };
  const cop = Number(json?.rates?.COP);
  if (!Number.isFinite(cop) || cop <= 1000) {
    throw new Error('Tasa COP inválida en respuesta');
  }
  return {
    rate: Math.round(cop * 100) / 100,
    source: 'ExchangeRate API',
    updatedAt: new Date().toISOString(),
    isLive: true,
  };
}

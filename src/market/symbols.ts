export interface SymbolPrecision {
  priceDecimals: number;
  quantityDecimals: number;
}

export interface SymbolInfo extends SymbolPrecision {
  symbol: string;
  base: string;
  quote: string;
}

/**
 * Symbols available in the workstation (the watchlist and the cluster symbol pickers).
 * The decimals are a fallback only: at runtime they are replaced with values derived from
 * Binance exchangeInfo (PRICE_FILTER.tickSize / LOT_SIZE.stepSize).
 */
export const SYMBOLS: readonly SymbolInfo[] = [
  { symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT', priceDecimals: 2, quantityDecimals: 5 },
  { symbol: 'ETHUSDT', base: 'ETH', quote: 'USDT', priceDecimals: 2, quantityDecimals: 4 },
  { symbol: 'SOLUSDT', base: 'SOL', quote: 'USDT', priceDecimals: 2, quantityDecimals: 3 },
  { symbol: 'BNBUSDT', base: 'BNB', quote: 'USDT', priceDecimals: 2, quantityDecimals: 3 },
  { symbol: 'XRPUSDT', base: 'XRP', quote: 'USDT', priceDecimals: 4, quantityDecimals: 1 },
  { symbol: 'ADAUSDT', base: 'ADA', quote: 'USDT', priceDecimals: 4, quantityDecimals: 1 },
  { symbol: 'DOGEUSDT', base: 'DOGE', quote: 'USDT', priceDecimals: 5, quantityDecimals: 0 },
  { symbol: 'AVAXUSDT', base: 'AVAX', quote: 'USDT', priceDecimals: 3, quantityDecimals: 2 },
  { symbol: 'LINKUSDT', base: 'LINK', quote: 'USDT', priceDecimals: 3, quantityDecimals: 2 },
  { symbol: 'DOTUSDT', base: 'DOT', quote: 'USDT', priceDecimals: 3, quantityDecimals: 2 },
];

export const SYMBOL_NAMES: readonly string[] = SYMBOLS.map((info) => info.symbol);

const BY_SYMBOL = new Map(SYMBOLS.map((info) => [info.symbol, info]));

export const DEFAULT_SYMBOL = 'BTCUSDT';

export function findSymbol(symbol: string): SymbolInfo | undefined {
  return BY_SYMBOL.get(symbol);
}

/** Fallback precision for a symbol (8 decimals for symbols not in the list). */
export function fallbackPrecision(symbol: string): SymbolPrecision {
  return BY_SYMBOL.get(symbol) ?? { priceDecimals: 8, quantityDecimals: 8 };
}

/** Number of decimals implied by a Binance tick/step size, e.g. "0.01000000" → 2, "1.00000000" → 0. */
export function decimalsFromStep(step: string): number {
  const [, fraction = ''] = step.split('.');
  return fraction.replace(/0+$/, '').length;
}

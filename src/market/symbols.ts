export interface SymbolInfo {
  symbol: string;
  base: string;
  quote: string;
  /** Reference price the mock market oscillates around. */
  basePrice: number;
  priceDecimals: number;
  quantityDecimals: number;
  /** Typical 24h traded value in the quote currency. */
  dailyQuoteVolume: number;
  /** Relative amplitude of the slow price swing (0.03 = ±3%). */
  volatility: number;
}

export const SYMBOLS: readonly SymbolInfo[] = [
  { symbol: 'BTCUSDT', base: 'BTC', quote: 'USDT', basePrice: 97_250, priceDecimals: 2, quantityDecimals: 5, dailyQuoteVolume: 2.1e9, volatility: 0.022 },
  { symbol: 'ETHUSDT', base: 'ETH', quote: 'USDT', basePrice: 3_412, priceDecimals: 2, quantityDecimals: 4, dailyQuoteVolume: 1.2e9, volatility: 0.03 },
  { symbol: 'SOLUSDT', base: 'SOL', quote: 'USDT', basePrice: 186.4, priceDecimals: 2, quantityDecimals: 2, dailyQuoteVolume: 6.1e8, volatility: 0.045 },
  { symbol: 'BNBUSDT', base: 'BNB', quote: 'USDT', basePrice: 689.3, priceDecimals: 2, quantityDecimals: 3, dailyQuoteVolume: 2.4e8, volatility: 0.025 },
  { symbol: 'XRPUSDT', base: 'XRP', quote: 'USDT', basePrice: 2.3471, priceDecimals: 4, quantityDecimals: 1, dailyQuoteVolume: 4.3e8, volatility: 0.05 },
  { symbol: 'ADAUSDT', base: 'ADA', quote: 'USDT', basePrice: 0.7812, priceDecimals: 4, quantityDecimals: 1, dailyQuoteVolume: 1.3e8, volatility: 0.05 },
  { symbol: 'DOGEUSDT', base: 'DOGE', quote: 'USDT', basePrice: 0.24531, priceDecimals: 5, quantityDecimals: 0, dailyQuoteVolume: 2.9e8, volatility: 0.06 },
  { symbol: 'AVAXUSDT', base: 'AVAX', quote: 'USDT', basePrice: 38.52, priceDecimals: 2, quantityDecimals: 2, dailyQuoteVolume: 9.5e7, volatility: 0.05 },
  { symbol: 'LINKUSDT', base: 'LINK', quote: 'USDT', basePrice: 21.437, priceDecimals: 3, quantityDecimals: 2, dailyQuoteVolume: 8.7e7, volatility: 0.045 },
  { symbol: 'DOTUSDT', base: 'DOT', quote: 'USDT', basePrice: 7.214, priceDecimals: 3, quantityDecimals: 2, dailyQuoteVolume: 5.2e7, volatility: 0.045 },
];

const BY_SYMBOL = new Map(SYMBOLS.map((info) => [info.symbol, info]));

export const DEFAULT_SYMBOL = 'BTCUSDT';

export function findSymbol(symbol: string): SymbolInfo | undefined {
  return BY_SYMBOL.get(symbol);
}

/** Returns symbol metadata, falling back to the default symbol for unknown symbols. */
export function getSymbolInfo(symbol: string): SymbolInfo {
  const info = BY_SYMBOL.get(symbol) ?? BY_SYMBOL.get(DEFAULT_SYMBOL);
  if (!info) throw new Error('Default symbol missing from symbol list');
  return info;
}

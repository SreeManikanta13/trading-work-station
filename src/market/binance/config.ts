/**
 * Binance Spot public market-data endpoints (production). No API keys are used anywhere.
 * Reference: https://github.com/binance/binance-spot-api-docs (rest-api.md, web-socket-streams.md,
 * faqs/market_data_only.md).
 */

/** REST hosts tried in order. data-api.binance.vision serves public market data only. */
export const REST_HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com'] as const;

/**
 * WebSocket hosts tried in order. The client switches to the next host after repeated failed
 * connection attempts. data-stream.binance.vision is the documented market-data-only alternative.
 */
export const STREAM_HOSTS = ['wss://stream.binance.com:9443', 'wss://data-stream.binance.vision:443'] as const;

/** Depth snapshot size. Weight 50 (501–1000 levels); far more than the panel displays. */
export const DEPTH_SNAPSHOT_LIMIT = 1000;
export const KLINE_INTERVAL = '1m';
export const KLINE_HISTORY_LIMIT = 500;
export const AGG_TRADES_HISTORY_LIMIT = 100;

export const streams = {
  ticker: (symbol: string) => `${symbol.toLowerCase()}@ticker`,
  depth: (symbol: string) => `${symbol.toLowerCase()}@depth@100ms`,
  aggTrade: (symbol: string) => `${symbol.toLowerCase()}@aggTrade`,
  kline: (symbol: string) => `${symbol.toLowerCase()}@kline_${KLINE_INTERVAL}`,
};

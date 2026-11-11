/**
 * Zod schemas for the Binance payloads we consume. Unknown fields are stripped, missing or
 * mistyped fields make the payload invalid so it can be dropped instead of corrupting state.
 */
import { z } from 'zod';

const decimal = z.string().regex(/^-?\d+(\.\d+)?$/, 'expected a decimal string');
const level = z.tuple([decimal, decimal]);

// ------------------------------------------------------------------ REST

export const DepthSnapshotSchema = z.object({
  lastUpdateId: z.number().int(),
  bids: z.array(level),
  asks: z.array(level),
});

export const Ticker24hSchema = z.object({
  symbol: z.string(),
  lastPrice: decimal,
  priceChangePercent: decimal,
  quoteVolume: decimal,
  highPrice: decimal,
  lowPrice: decimal,
  closeTime: z.number(),
});
export const Ticker24hListSchema = z.array(Ticker24hSchema);

export const AggTradeRestSchema = z.object({
  a: z.number().int(),
  p: decimal,
  q: decimal,
  T: z.number(),
  m: z.boolean(),
});
export const AggTradeListSchema = z.array(AggTradeRestSchema);

/** [openTime, open, high, low, close, volume, closeTime, quoteVolume, trades, takerBase, takerQuote, ignore] */
export const KlineRestSchema = z
  .tuple([z.number(), decimal, decimal, decimal, decimal, decimal, z.number()])
  .rest(z.unknown());
export const KlineListSchema = z.array(KlineRestSchema);

const FilterSchema = z.object({ filterType: z.string(), tickSize: decimal.optional(), stepSize: decimal.optional() });
export const ExchangeInfoSchema = z.object({
  symbols: z.array(z.object({ symbol: z.string(), filters: z.array(FilterSchema) })),
});

// ------------------------------------------------------------- WebSocket

export const DepthEventSchema = z.object({
  e: z.literal('depthUpdate'),
  E: z.number(),
  s: z.string(),
  U: z.number().int(),
  u: z.number().int(),
  b: z.array(level),
  a: z.array(level),
});

export const TickerEventSchema = z.object({
  e: z.literal('24hrTicker'),
  E: z.number(),
  s: z.string(),
  c: decimal,
  P: decimal,
  q: decimal,
  h: decimal,
  l: decimal,
});

export const AggTradeEventSchema = z.object({
  e: z.literal('aggTrade'),
  E: z.number(),
  s: z.string(),
  a: z.number().int(),
  p: decimal,
  q: decimal,
  T: z.number(),
  m: z.boolean(),
});

export const KlineEventSchema = z.object({
  e: z.literal('kline'),
  E: z.number(),
  s: z.string(),
  k: z.object({
    t: z.number(),
    T: z.number(),
    i: z.string(),
    o: decimal,
    c: decimal,
    h: decimal,
    l: decimal,
    v: decimal,
    x: z.boolean(),
  }),
});

/** Combined-stream envelope: {"stream": "<name>", "data": <payload>}. */
export const StreamEnvelopeSchema = z.object({ stream: z.string(), data: z.unknown() });
const requestId = z.union([z.number(), z.string(), z.null()]);

/**
 * Responses to control requests (SUBSCRIBE / UNSUBSCRIBE …), as documented in
 * web-socket-streams.md: success is {"result": null, "id": 1}; errors are top-level
 * {"code": 2, "msg": "…", "id": 1}, where `id` is not always present.
 */
export const ControlSuccessSchema = z.object({ result: z.unknown(), id: requestId });
export const ControlErrorSchema = z.object({ code: z.number(), msg: z.string(), id: requestId.optional() });

export type DepthSnapshot = z.infer<typeof DepthSnapshotSchema>;
export type DepthEvent = z.infer<typeof DepthEventSchema>;
export type TickerEvent = z.infer<typeof TickerEventSchema>;
export type AggTradeEvent = z.infer<typeof AggTradeEventSchema>;
export type KlineEvent = z.infer<typeof KlineEventSchema>;
export type Ticker24h = z.infer<typeof Ticker24hSchema>;
export type AggTradeRest = z.infer<typeof AggTradeRestSchema>;
export type KlineRest = z.infer<typeof KlineRestSchema>;
export type ExchangeInfo = z.infer<typeof ExchangeInfoSchema>;

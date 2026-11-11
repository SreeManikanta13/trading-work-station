/**
 * Deterministic mock market.
 *
 * Every value is a pure function of (symbol, time), so all browser windows show the same
 * prices without coordinating, and tests are reproducible.
 */
import Decimal from 'decimal.js-light';
import { getSymbolInfo, type SymbolInfo } from './symbols';
import type { BookLevel, Candle, OrderBook, Ticker, Trade } from './types';

const TWO_PI = Math.PI * 2;
const DAY_MS = 86_400_000;

/** FNV-1a hash of the parts, mapped to [0, 1). */
function rand(...parts: (string | number)[]): number {
  let h = 0x811c9dc5;
  const key = parts.join('|');
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Final avalanche so consecutive keys don't produce correlated values.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 0x1_0000_0000;
}

function rawPrice(info: SymbolInfo, timeMs: number): number {
  const t = timeMs / 1000;
  const phase = rand(info.symbol, 'phase') * TWO_PI;
  const v = info.volatility;
  const swing =
    v * Math.sin((TWO_PI * t) / 32_400 + phase) + // ~9h cycle
    0.35 * v * Math.sin((TWO_PI * t) / 2_820 + phase * 2) + // ~47m cycle
    0.12 * v * Math.sin((TWO_PI * t) / 370 + phase * 3) + // ~6m cycle
    0.015 * v * (rand(info.symbol, 'noise', Math.floor(t)) - 0.5); // per-second noise
  return info.basePrice * (1 + swing);
}

function roundTo(value: number, decimals: number, mode = Decimal.ROUND_HALF_UP): Decimal {
  return new Decimal(value).toDecimalPlaces(decimals, mode);
}

export function priceAt(symbol: string, timeMs: number): string {
  const info = getSymbolInfo(symbol);
  return roundTo(rawPrice(info, timeMs), info.priceDecimals).toFixed(info.priceDecimals);
}

function quantityFor(info: SymbolInfo, notional: number, price: number): string {
  const step = new Decimal(1).div(new Decimal(10).pow(info.quantityDecimals));
  const qty = roundTo(notional / price, info.quantityDecimals);
  return (qty.lessThan(step) ? step : qty).toFixed(info.quantityDecimals);
}

export function getTicker(symbol: string, timeMs: number): Ticker {
  const info = getSymbolInfo(symbol);
  const last = new Decimal(priceAt(symbol, timeMs));
  const open = new Decimal(priceAt(symbol, timeMs - DAY_MS));
  const hour = Math.floor(timeMs / 3_600_000);
  const volume = info.dailyQuoteVolume * (0.85 + 0.3 * rand(symbol, 'vol', hour));
  return {
    symbol,
    lastPrice: last.toFixed(info.priceDecimals),
    changePercent: last.minus(open).div(open).times(100).toFixed(2),
    quoteVolume: new Decimal(volume).toFixed(0),
  };
}

export function getOrderBook(symbol: string, timeMs: number, depth = 15): OrderBook {
  const info = getSymbolInfo(symbol);
  const second = Math.floor(timeMs / 1000);
  const mid = rawPrice(info, timeMs);
  const tick = new Decimal(1).div(new Decimal(10).pow(info.priceDecimals));
  const bestBid = roundTo(mid, info.priceDecimals, Decimal.ROUND_DOWN);
  const levelNotional = info.dailyQuoteVolume / 40_000;

  const side = (name: 'bid' | 'ask', start: Decimal, direction: 1 | -1): BookLevel[] => {
    const levels: BookLevel[] = [];
    let price = start;
    for (let i = 0; i < depth; i++) {
      const r = rand(symbol, name, i, second);
      // Liquidity thickens slightly away from the touch, with occasional large resting orders.
      const size = levelNotional * (0.15 + r * r * 2.5 + i * 0.04) * (r > 0.93 ? 4 : 1);
      levels.push({ price: price.toFixed(info.priceDecimals), quantity: quantityFor(info, size, mid) });
      const gapTicks = 1 + Math.floor(rand(symbol, name, 'gap', i, second) * 3);
      price = price.plus(tick.times(gapTicks * direction));
    }
    return levels;
  };

  return { bids: side('bid', bestBid, -1), asks: side('ask', bestBid.plus(tick), 1) };
}

export function getRecentTrades(symbol: string, timeMs: number, limit = 40): Trade[] {
  const info = getSymbolInfo(symbol);
  const trades: Trade[] = [];
  const tick = 1 / 10 ** info.priceDecimals;
  const tradeNotional = info.dailyQuoteVolume / 120_000;

  for (let second = Math.floor(timeMs / 1000); trades.length < limit; second--) {
    const count = Math.floor(rand(symbol, 'n', second) * 4); // 0–3 trades per second
    const base = rawPrice(info, second * 1000);
    const inSecond: Trade[] = [];
    for (let k = 0; k < count; k++) {
      const r = rand(symbol, 't', second, k);
      const side = r < 0.5 ? 'buy' : 'sell';
      const price = base + (side === 'buy' ? tick : 0) * Math.floor(r * 3);
      const size = tradeNotional * (0.05 + -Math.log(1 - rand(symbol, 'q', second, k)) * 0.8);
      inSecond.push({
        id: `${second}-${k}`,
        time: second * 1000 + Math.floor(rand(symbol, 'ms', second, k) * 1000),
        price: roundTo(price, info.priceDecimals).toFixed(info.priceDecimals),
        quantity: quantityFor(info, size, price),
        side,
      });
    }
    inSecond.sort((a, b) => b.time - a.time);
    trades.push(...inSecond);
  }
  return trades.slice(0, limit);
}

const SAMPLES_PER_CANDLE = 12;

/** Builds the candle that opens at `openSec`, using only prices up to `nowMs`. */
export function getCandle(symbol: string, openSec: number, intervalSec: number, nowMs: number): Candle {
  const info = getSymbolInfo(symbol);
  const endMs = Math.min(nowMs, (openSec + intervalSec) * 1000 - 1000);
  const stepMs = (intervalSec * 1000) / SAMPLES_PER_CANDLE;
  const prices: number[] = [];
  for (let t = openSec * 1000; t <= endMs; t += stepMs) {
    prices.push(Number(priceAt(symbol, t)));
  }
  prices.push(Number(priceAt(symbol, endMs)));
  const open = prices[0] ?? info.basePrice;
  const close = prices[prices.length - 1] ?? open;
  const elapsed = Math.max(0, Math.min(1, (endMs / 1000 - openSec + 1) / intervalSec));
  const volume =
    (info.dailyQuoteVolume / (86_400 / intervalSec) / open) * (0.3 + rand(symbol, 'cv', openSec) * 1.6) * elapsed;
  return { time: openSec, open, high: Math.max(...prices), low: Math.min(...prices), close, volume };
}

export function getCandles(symbol: string, nowMs: number, count = 240, intervalSec = 60): Candle[] {
  const currentOpen = Math.floor(nowMs / 1000 / intervalSec) * intervalSec;
  const candles: Candle[] = [];
  for (let i = count - 1; i >= 0; i--) {
    candles.push(getCandle(symbol, currentOpen - i * intervalSec, intervalSec, nowMs));
  }
  return candles;
}

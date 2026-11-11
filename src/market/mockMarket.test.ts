import Decimal from 'decimal.js-light';
import { getCandles, getOrderBook, getRecentTrades, getTicker, priceAt } from './mockMarket';
import { formatCompact, formatDecimal, formatPercent } from './format';

const NOW = Date.UTC(2026, 0, 5, 3, 0, 15);

describe('mock market', () => {
  it('is deterministic for a given symbol and time', () => {
    expect(getTicker('BTCUSDT', NOW)).toEqual(getTicker('BTCUSDT', NOW));
    expect(getOrderBook('ETHUSDT', NOW)).toEqual(getOrderBook('ETHUSDT', NOW));
  });

  it('rounds prices to the symbol precision', () => {
    expect(priceAt('BTCUSDT', NOW)).toMatch(/^\d+\.\d{2}$/);
    expect(priceAt('DOGEUSDT', NOW)).toMatch(/^\d+\.\d{5}$/);
  });

  it('produces a non-crossed, correctly sorted order book', () => {
    const { bids, asks } = getOrderBook('SOLUSDT', NOW, 10);
    expect(bids).toHaveLength(10);
    expect(asks).toHaveLength(10);
    const bidPrices = bids.map((l) => new Decimal(l.price));
    const askPrices = asks.map((l) => new Decimal(l.price));
    expect(bidPrices[0]?.lessThan(askPrices[0] ?? 0)).toBe(true);
    bidPrices.slice(1).forEach((p, i) => { expect(p.lessThan(bidPrices[i] ?? 0)).toBe(true); });
    askPrices.slice(1).forEach((p, i) => { expect(p.greaterThan(askPrices[i] ?? 0)).toBe(true); });
  });

  it('returns recent trades newest first', () => {
    const trades = getRecentTrades('ETHUSDT', NOW, 25);
    expect(trades).toHaveLength(25);
    trades.slice(1).forEach((t, i) => { expect(t.time).toBeLessThanOrEqual(trades[i]?.time ?? 0); });
  });

  it('keeps the last candle close in line with the last price', () => {
    const candles = getCandles('BTCUSDT', NOW, 30);
    const last = candles[candles.length - 1];
    expect(candles).toHaveLength(30);
    expect(last?.close).toBe(Number(getTicker('BTCUSDT', NOW).lastPrice));
    candles.forEach((c) => {
      expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
    });
  });
});

describe('formatting', () => {
  it('formats decimal strings without float conversion', () => {
    expect(formatDecimal('97250.10')).toBe('97,250.10');
    expect(formatDecimal('-1234567.000001')).toBe('-1,234,567.000001');
    expect(formatDecimal('0.24531')).toBe('0.24531');
  });

  it('formats compact values and percentages', () => {
    expect(formatCompact('2100000000')).toBe('2.10B');
    expect(formatCompact(12_500)).toBe('12.50K');
    expect(formatPercent('1.20')).toBe('+1.20%');
    expect(formatPercent('-0.45')).toBe('-0.45%');
  });
});

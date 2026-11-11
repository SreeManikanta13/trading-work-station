/**
 * Order book processing throughput (see PERF.md). Run with `npm run bench`.
 * Measures the work done for every depth event, independent of rendering.
 */
import { bench, describe } from 'vitest';
import { DepthEventSchema } from './binance/schemas';
import { OrderBookSync, type DepthUpdate } from './orderBook';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** A synced book with `levels` per side and a stream of events with `changes` per side. */
function setup(levels: number, changes: number, events = 2000) {
  const rand = rng(1);
  const price = (k: number) => (70_000 + k * 0.01).toFixed(8);
  const qty = () => (rand() * 3).toFixed(8);
  const book = new OrderBookSync();
  book.applySnapshot({
    lastUpdateId: 0,
    bids: Array.from({ length: levels }, (_, i) => [price(-i - 1), qty()] as [string, string]),
    asks: Array.from({ length: levels }, (_, i) => [price(i), qty()] as [string, string]),
  });
  let id = 0;
  const stream: DepthUpdate[] = Array.from({ length: events }, () => {
    const side = (sign: number) =>
      Array.from({ length: changes }, () => [price(sign * Math.floor(rand() * levels)), rand() < 0.15 ? '0.00000000' : qty()] as [string, string]);
    const U = id + 1;
    id += 2 * changes;
    return { U, u: id, b: side(-1), a: side(1) };
  });
  return { book, stream };
}

describe('order book: apply a depth event', () => {
  for (const [levels, changes] of [
    [1000, 20],
    [5000, 20],
    [1000, 100],
  ] as const) {
    const { book, stream } = setup(levels, changes);
    let i = 0;
    let id = book.lastUpdateId ?? 0;
    // Reuse the generated level changes but always with the next update ids, so every event is
    // actually applied (re-sending old ids would only measure the cheap "ignored" path).
    bench(`${levels} levels/side, ${changes} changes/side per event`, () => {
      const next = stream[i++ % stream.length];
      if (!next) throw new Error('no events');
      const { b, a } = next;
      const U = id + 1;
      id += 2 * changes;
      if (book.handleEvent({ U, u: id, b, a }) !== 'applied') throw new Error('event not applied');
    });
  }
});

describe('order book: publish top 25 levels per side', () => {
  for (const levels of [1000, 5000]) {
    const { book } = setup(levels, 1, 1);
    bench(`${levels} levels/side`, () => {
      book.top(25);
    });
  }
});

describe('stream message: JSON.parse + schema validation of a depth event', () => {
  const { stream } = setup(1000, 20, 1);
  const first = stream[0];
  if (!first) throw new Error('no events');
  const raw = JSON.stringify({ stream: 'btcusdt@depth@100ms', data: { e: 'depthUpdate', E: 1, s: 'BTCUSDT', ...first } });
  bench('20 changes/side', () => {
    const envelope = JSON.parse(raw) as { data: unknown };
    DepthEventSchema.parse(envelope.data);
  });
});

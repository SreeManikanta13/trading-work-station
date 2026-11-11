import { OrderBookSync, normalizePrice, type DepthSnapshotData, type DepthUpdate } from './orderBook';

const event = (U: number, u: number, b: [string, string][] = [], a: [string, string][] = []): DepthUpdate => ({ U, u, b, a });

const snapshot = (lastUpdateId: number): DepthSnapshotData => ({
  lastUpdateId,
  bids: [
    ['100.00', '1.0'],
    ['99.00', '2.0'],
    ['98.00', '3.0'],
  ],
  asks: [
    ['101.00', '1.5'],
    ['102.00', '2.5'],
  ],
});

const prices = (levels: { price: string }[]) => levels.map((l) => l.price);

describe('OrderBookSync — initial synchronisation', () => {
  it('buffers events and shows nothing until a snapshot is applied', () => {
    const book = new OrderBookSync();
    expect(book.handleEvent(event(10, 12))).toBe('buffered');
    expect(book.status).toBe('buffering');
    expect(book.top(10)).toEqual({ bids: [], asks: [] });
    expect(book.firstBufferedUpdateId).toBe(10);
  });

  it('discards buffered events covered by the snapshot and applies the rest in order', () => {
    const book = new OrderBookSync();
    book.handleEvent(event(10, 12, [['100.00', '9']])); // u <= lastUpdateId: discarded
    book.handleEvent(event(13, 15, [['100.00', '5']])); // straddles lastUpdateId 14: applied
    book.handleEvent(event(16, 16, [], [['101.00', '0.5']])); // applied

    expect(book.applySnapshot(snapshot(14))).toBe('synced');
    expect(book.status).toBe('synced');
    expect(book.lastUpdateId).toBe(16);
    const { bids, asks } = book.top(10);
    expect(bids[0]).toEqual({ price: '100', quantity: '5' });
    expect(asks[0]).toEqual({ price: '101', quantity: '0.5' });
  });

  it('rejects a snapshot older than the first buffered event so a newer one can be fetched', () => {
    const book = new OrderBookSync();
    book.handleEvent(event(50, 52));
    expect(book.applySnapshot(snapshot(40))).toBe('stale');
    expect(book.status).toBe('buffering');
    expect(book.bufferedCount).toBe(1); // buffer kept for the next snapshot
    expect(book.applySnapshot(snapshot(51))).toBe('synced');
    expect(book.lastUpdateId).toBe(52);
  });

  it('can sync when the snapshot is newer than every buffered event', () => {
    const book = new OrderBookSync();
    book.handleEvent(event(10, 12));
    expect(book.applySnapshot(snapshot(20))).toBe('synced');
    expect(book.lastUpdateId).toBe(20);
    expect(book.handleEvent(event(21, 22))).toBe('applied');
  });

  it('detects a gap inside the buffered events after the snapshot', () => {
    const book = new OrderBookSync();
    book.handleEvent(event(10, 15));
    book.handleEvent(event(20, 22)); // 16–19 missing
    book.handleEvent(event(23, 24));
    expect(book.applySnapshot(snapshot(12))).toBe('gap');
    expect(book.status).toBe('buffering');
    expect(book.top(5)).toEqual({ bids: [], asks: [] });
    // The gap event and everything after it are buffered for the next snapshot.
    expect(book.firstBufferedUpdateId).toBe(20);
    expect(book.bufferedCount).toBe(2);
  });

  it('sorts bids high to low and asks low to high', () => {
    const book = new OrderBookSync();
    book.applySnapshot(snapshot(1));
    const { bids, asks } = book.top(10);
    expect(prices(bids)).toEqual(['100', '99', '98']);
    expect(prices(asks)).toEqual(['101', '102']);
    expect(prices(book.top(2).bids)).toEqual(['100', '99']);
  });
});

describe('OrderBookSync — live updates', () => {
  function syncedBook() {
    const book = new OrderBookSync();
    book.handleEvent(event(100, 101));
    book.applySnapshot(snapshot(100));
    return book; // lastUpdateId 101
  }

  it('ignores duplicate and old events', () => {
    const book = syncedBook();
    expect(book.handleEvent(event(102, 103, [['100.00', '7']]))).toBe('applied');
    expect(book.handleEvent(event(102, 103, [['100.00', '999']]))).toBe('ignored'); // duplicate
    expect(book.handleEvent(event(90, 95, [['100.00', '999']]))).toBe('ignored'); // old
    expect(book.top(1).bids[0]).toEqual({ price: '100', quantity: '7' });
    expect(book.lastUpdateId).toBe(103);
  });

  it('applies an event that partially overlaps the current update id', () => {
    const book = syncedBook();
    expect(book.handleEvent(event(100, 104, [['99.00', '4']]))).toBe('applied');
    expect(book.lastUpdateId).toBe(104);
  });

  it('removes levels with zero quantity and inserts new levels', () => {
    const book = syncedBook();
    book.handleEvent(event(102, 102, [['100.00', '0.00000000'], ['99.50', '1.25']], [['101.00', '0']]));
    const { bids, asks } = book.top(10);
    expect(prices(bids)).toEqual(['99.5', '99', '98']);
    expect(prices(asks)).toEqual(['102']);
  });

  it('treats differently formatted prices as the same level', () => {
    const book = syncedBook();
    book.handleEvent(event(102, 102, [['100.00000000', '0']]));
    expect(prices(book.top(10).bids)).toEqual(['99', '98']);
  });

  it('invalidates the book on a sequence gap and never reports it as synced', () => {
    const book = syncedBook();
    expect(book.handleEvent(event(105, 106))).toBe('gap'); // 102–104 missing
    expect(book.status).toBe('buffering');
    expect(book.lastUpdateId).toBeNull();
    expect(book.top(10)).toEqual({ bids: [], asks: [] });
    expect(book.firstBufferedUpdateId).toBe(105);
  });

  it('resynchronises after a gap with a new snapshot', () => {
    const book = syncedBook();
    book.handleEvent(event(105, 106));
    book.handleEvent(event(107, 108, [['97.00', '1']]));
    expect(book.applySnapshot(snapshot(106))).toBe('synced');
    expect(book.lastUpdateId).toBe(108);
    expect(prices(book.top(10).bids)).toContain('97');
  });
});

describe('OrderBookSync — reconnect recovery', () => {
  it('discards everything on invalidate and syncs again from new events and a new snapshot', () => {
    const book = new OrderBookSync();
    book.handleEvent(event(10, 11));
    book.applySnapshot(snapshot(10));
    expect(book.status).toBe('synced');

    book.invalidate(); // stream disconnected: events may have been missed
    expect(book.status).toBe('buffering');
    expect(book.top(5)).toEqual({ bids: [], asks: [] });
    expect(book.bufferedCount).toBe(0);

    // After reconnecting, the update IDs have moved on.
    book.handleEvent(event(500, 502, [['100.00', '0']]));
    book.handleEvent(event(503, 503, [], [['101.50', '4']]));
    expect(book.applySnapshot({ lastUpdateId: 501, bids: [['100.00', '1'], ['99.00', '1']], asks: [['102.00', '1']] })).toBe('synced');
    expect(book.lastUpdateId).toBe(503);
    expect(prices(book.top(5).bids)).toEqual(['99']);
    expect(prices(book.top(5).asks)).toEqual(['101.5', '102']);
  });

  it('ignores a snapshot when not waiting for one', () => {
    const book = new OrderBookSync();
    book.applySnapshot(snapshot(1));
    expect(book.applySnapshot(snapshot(5))).toBe('ignored');
    expect(book.lastUpdateId).toBe(1);
  });
});

describe('OrderBookSync — bounds', () => {
  it('drops the oldest buffered events beyond the limit (a stale snapshot is then detected)', () => {
    const book = new OrderBookSync({ maxBufferedEvents: 3 });
    for (let i = 1; i <= 5; i++) book.handleEvent(event(i * 10, i * 10 + 9));
    expect(book.bufferedCount).toBe(3);
    expect(book.firstBufferedUpdateId).toBe(30);
    expect(book.applySnapshot(snapshot(15))).toBe('stale');
  });

  it('keeps at most maxLevelsPerSide levels, dropping those furthest from the touch', () => {
    const book = new OrderBookSync({ maxLevelsPerSide: 2 });
    book.applySnapshot(snapshot(1));
    expect(book.levelCount()).toEqual({ bids: 2, asks: 2 });
    expect(prices(book.top(10).bids)).toEqual(['100', '99']);
    book.handleEvent(event(2, 2, [], [['100.50', '1']]));
    expect(prices(book.top(10).asks)).toEqual(['100.5', '101']);
  });
});

describe('normalizePrice', () => {
  it('trims trailing zeros without float conversion', () => {
    expect(normalizePrice('100.10000000')).toBe('100.1');
    expect(normalizePrice('5.00000000')).toBe('5');
    expect(normalizePrice('0.00000012')).toBe('0.00000012');
    expect(normalizePrice('42')).toBe('42');
  });
});

describe('OrderBookSync — top-k selection', () => {
  it('returns exactly the same levels as a full sort, after many random updates', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const book = new OrderBookSync();
    const reference = { bids: new Map<string, string>(), asks: new Map<string, string>() };
    const level = (side: 'bids' | 'asks') => {
      const price = (side === 'bids' ? 1000 - Math.floor(rand() * 400) : 1001 + Math.floor(rand() * 400)) / 100;
      const qty = rand() < 0.2 ? '0' : (rand() * 5).toFixed(3);
      if (qty === '0') reference[side].delete(String(price));
      else reference[side].set(String(price), qty);
      return [price.toFixed(2), qty] as [string, string];
    };
    book.applySnapshot({ lastUpdateId: 0, bids: [], asks: [] });
    for (let u = 1; u <= 2000; u++) book.handleEvent(event(u, u, [level('bids')], [level('asks')]));

    const expected = (side: 'bids' | 'asks', desc: boolean) =>
      [...reference[side]]
        .sort((a, b) => (desc ? Number(b[0]) - Number(a[0]) : Number(a[0]) - Number(b[0])))
        .slice(0, 25)
        .map(([price, quantity]) => ({ price, quantity }));
    const top = book.top(25);
    expect(top.bids).toEqual(expected('bids', true));
    expect(top.asks).toEqual(expected('asks', false));
  });
});

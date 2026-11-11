/**
 * Local order book maintained from a REST depth snapshot plus diff-depth stream events, following
 * Binance's "How to manage a local order book correctly" procedure (web-socket-streams.md).
 *
 * Pure state machine with no I/O: the caller feeds it stream events and snapshots, and is told
 * when a (new) snapshot is needed.
 *
 *   buffering ──applySnapshot()──▶ synced ──gap──▶ buffering (book discarded)
 *       ▲                                              │
 *       └──────────── invalidate() (e.g. reconnect) ◀──┘
 */
import type { BookLevel } from './types';

export interface DepthUpdate {
  /** First update ID in the event. */
  U: number;
  /** Final update ID in the event. */
  u: number;
  b: readonly (readonly [string, string])[];
  a: readonly (readonly [string, string])[];
}

export interface DepthSnapshotData {
  lastUpdateId: number;
  bids: readonly (readonly [string, string])[];
  asks: readonly (readonly [string, string])[];
}

export type SyncStatus = 'buffering' | 'synced';

/**
 * - `buffered`: waiting for a snapshot; the event was stored.
 * - `applied`: the event updated the book.
 * - `ignored`: the event is older than the book (duplicate or already covered by the snapshot).
 * - `gap`: events were missed; the book was discarded and a new snapshot is needed.
 */
export type EventResult = 'buffered' | 'applied' | 'ignored' | 'gap';

/**
 * - `synced`: the book is live.
 * - `stale`: the snapshot is older than the first buffered event; fetch another one.
 * - `gap`: the buffered events themselves contain a gap; fetch another snapshot.
 * - `ignored`: not waiting for a snapshot.
 */
export type SnapshotResult = 'synced' | 'stale' | 'gap' | 'ignored';

interface OrderBookSyncOptions {
  /** Maximum buffered events while waiting for a snapshot; the oldest are dropped first. */
  maxBufferedEvents?: number;
  /** Maximum price levels kept per side; the levels furthest from the touch are dropped. */
  maxLevelsPerSide?: number;
}

function isZero(quantity: string): boolean {
  return Number(quantity) === 0;
}

/** "100.10000000" → "100.1", "5.00" → "5". Avoids float formatting (no exponent notation). */
export function normalizePrice(price: string): string {
  return price.includes('.') ? price.replace(/\.?0+$/, '') : price;
}

export class OrderBookSync {
  private statusValue: SyncStatus = 'buffering';
  private updateId: number | null = null;
  private buffer: DepthUpdate[] = [];
  private readonly bids = new Map<string, string>();
  private readonly asks = new Map<string, string>();
  private readonly maxBufferedEvents: number;
  private readonly maxLevelsPerSide: number;

  constructor({ maxBufferedEvents = 2000, maxLevelsPerSide = 5000 }: OrderBookSyncOptions = {}) {
    this.maxBufferedEvents = maxBufferedEvents;
    this.maxLevelsPerSide = maxLevelsPerSide;
  }

  get status(): SyncStatus {
    return this.statusValue;
  }

  /** Update ID of the local book, or null while not synced. */
  get lastUpdateId(): number | null {
    return this.updateId;
  }

  get bufferedCount(): number {
    return this.buffer.length;
  }

  /** `U` of the first buffered event: the snapshot must be at least this recent. */
  get firstBufferedUpdateId(): number | null {
    return this.buffer[0]?.U ?? null;
  }

  handleEvent(event: DepthUpdate): EventResult {
    if (this.statusValue === 'buffering') {
      this.buffer.push(event);
      // Dropping the oldest is safe: a snapshot older than the new first event is rejected as stale.
      if (this.buffer.length > this.maxBufferedEvents) this.buffer.shift();
      return 'buffered';
    }

    const current = this.updateId ?? 0;
    // u === current is a repeat of the last applied event; quantities are absolute, so skipping is safe.
    if (event.u <= current) return 'ignored';
    if (event.U > current + 1) {
      this.invalidate();
      // The event that revealed the gap is valid new data: keep it as the first buffered event.
      this.buffer.push(event);
      return 'gap';
    }
    this.apply(event);
    return 'applied';
  }

  applySnapshot(snapshot: DepthSnapshotData): SnapshotResult {
    if (this.statusValue !== 'buffering') return 'ignored';
    const firstU = this.firstBufferedUpdateId;
    if (firstU !== null && snapshot.lastUpdateId < firstU) return 'stale';

    this.bids.clear();
    this.asks.clear();
    this.setLevels(this.bids, snapshot.bids);
    this.setLevels(this.asks, snapshot.asks);
    this.updateId = snapshot.lastUpdateId;
    this.statusValue = 'synced';

    const pending = this.buffer.filter((event) => event.u > snapshot.lastUpdateId);
    this.buffer = [];
    for (const event of pending) {
      if (this.handleEvent(event) === 'gap') {
        // The gap event is now buffered; keep buffering the rest after it.
        const index = pending.indexOf(event);
        for (const later of pending.slice(index + 1)) this.handleEvent(later);
        return 'gap';
      }
    }
    this.prune();
    return 'synced';
  }

  /** Discards the book and buffer, e.g. after the stream disconnected. */
  invalidate(): void {
    this.statusValue = 'buffering';
    this.updateId = null;
    this.buffer = [];
    this.bids.clear();
    this.asks.clear();
  }

  /** Best `depth` levels per side: bids high→low, asks low→high. Empty unless synced. */
  top(depth: number): { bids: BookLevel[]; asks: BookLevel[] } {
    if (this.statusValue !== 'synced') return { bids: [], asks: [] };
    return { bids: this.sorted(this.bids, 'desc').slice(0, depth), asks: this.sorted(this.asks, 'asc').slice(0, depth) };
  }

  levelCount(): { bids: number; asks: number } {
    return { bids: this.bids.size, asks: this.asks.size };
  }

  private apply(event: DepthUpdate): void {
    this.setLevels(this.bids, event.b);
    this.setLevels(this.asks, event.a);
    this.updateId = event.u;
    if (this.bids.size > this.maxLevelsPerSide || this.asks.size > this.maxLevelsPerSide) this.prune();
  }

  private setLevels(side: Map<string, string>, levels: readonly (readonly [string, string])[]): void {
    for (const [price, quantity] of levels) {
      // Normalise the key so "100.10" and "100.1000" refer to the same level.
      const key = normalizePrice(price);
      if (isZero(quantity)) side.delete(key);
      else side.set(key, quantity);
    }
  }

  private sorted(side: Map<string, string>, order: 'asc' | 'desc'): BookLevel[] {
    const levels = [...side].map(([price, quantity]) => ({ price, quantity }));
    levels.sort((a, b) => (order === 'asc' ? Number(a.price) - Number(b.price) : Number(b.price) - Number(a.price)));
    return levels;
  }

  private prune(): void {
    for (const [side, order] of [
      [this.bids, 'desc'],
      [this.asks, 'asc'],
    ] as const) {
      if (side.size <= this.maxLevelsPerSide) continue;
      for (const level of this.sorted(side, order).slice(this.maxLevelsPerSide)) side.delete(level.price);
    }
  }
}

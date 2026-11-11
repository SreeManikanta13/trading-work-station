import { DEPTH_SNAPSHOT_LIMIT, streams } from '../binance/config';
import { DepthEventSchema } from '../binance/schemas';
import type { ConnectionEvent } from '../binance/streamClient';
import { backoffDelay } from '../backoff';
import { OrderBookSync } from '../orderBook';
import type { OrderBookSyncReason, OrderBookView } from '../types';
import { errorMessage, retryDelay } from './errors';
import type { Feed, FeedContext, FeedSnapshot } from './types';

/** Price levels per side published to the UI. */
export const PUBLISHED_DEPTH = 25;

/**
 * Keeps a synchronised local order book for one symbol (diff-depth stream + REST snapshot).
 *
 * 1. Subscribe to `<symbol>@depth@100ms`; events are buffered by OrderBookSync.
 * 2. On the first buffered event, fetch a REST snapshot.
 * 3. Apply it: stale → fetch again shortly; synced → live.
 * 4. A sequence gap or a dropped connection discards the book; the next event starts step 2 again.
 *
 * Late REST responses from a previous attempt are ignored (generation counter).
 */
export class DepthFeed implements Feed {
  readonly collection = 'orderBooks' as const;
  readonly symbol: string;
  private readonly ctx: FeedContext;
  private readonly book = new OrderBookSync();
  private unsubscribe: (() => void) | null = null;
  private generation = 0;
  private fetching = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private message: string | null = null;
  private reason: OrderBookSyncReason = 'initial';
  private updatedAt: number | null = null;
  private stopped = false;
  /** Snapshot requests made (for diagnostics and tests). */
  snapshotRequests = 0;
  malformedEvents = 0;

  constructor(symbol: string, ctx: FeedContext) {
    this.symbol = symbol;
    this.ctx = ctx;
  }

  start(): void {
    this.unsubscribe = this.ctx.stream.subscribe(streams.depth(this.symbol), this.handleMessage);
  }

  stop(): void {
    this.stopped = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.resetAttempt();
  }

  onConnectionEvent(event: ConnectionEvent): void {
    // Events may have been missed while disconnected: never keep showing the old book as live.
    if (event === 'lost') this.invalidate('disconnected', 'Connection lost — book discarded until resynchronised');
  }

  snapshot(): FeedSnapshot {
    return { collection: 'orderBooks', value: this.view() };
  }

  view(): OrderBookView {
    if (this.book.status === 'synced') {
      return {
        status: 'live',
        ...this.book.top(PUBLISHED_DEPTH),
        lastUpdateId: this.book.lastUpdateId,
        syncReason: null,
        message: null,
        updatedAt: this.updatedAt,
      };
    }
    return {
      status: this.reason === 'snapshot-failed' ? 'error' : 'syncing',
      bids: [],
      asks: [],
      lastUpdateId: null,
      syncReason: this.reason,
      message: this.message,
      updatedAt: null,
    };
  }

  private readonly handleMessage = (raw: unknown): void => {
    const parsed = DepthEventSchema.safeParse(raw);
    if (!parsed.success || parsed.data.s !== this.symbol) {
      this.malformedEvents++;
      return;
    }
    this.ctx.observeEventTime(parsed.data.E);
    const result = this.book.handleEvent(parsed.data);
    if (result === 'gap') {
      this.resetAttempt();
      this.reason = 'gap';
      this.message = 'Missed depth updates (sequence gap) — book discarded, resynchronising';
    }
    if (result === 'applied') this.updatedAt = Date.now();
    if (this.book.status === 'buffering') this.requestSnapshot();
    // A gap invalidates the book: publish at once rather than on the next throttled flush.
    if (result !== 'ignored') this.ctx.markDirty(result === 'gap');
  };

  private requestSnapshot(): void {
    if (this.fetching || this.retryTimer !== null || this.stopped) return;
    this.fetching = true;
    this.snapshotRequests++;
    const generation = this.generation;
    this.ctx.rest.getDepth(this.symbol, DEPTH_SNAPSHOT_LIMIT).then(
      (snapshot) => {
        if (generation !== this.generation || this.stopped) return;
        this.fetching = false;
        const result = this.book.applySnapshot(snapshot);
        if (result === 'synced') {
          this.attempt = 0;
          this.message = null;
          this.updatedAt = Date.now();
        } else if (result === 'gap') {
          // The buffered events themselves have a gap: the replayed book was invalid.
          this.reason = 'gap';
          this.message = 'Missed depth updates (sequence gap) — book discarded, resynchronising';
          this.scheduleRetry(backoffDelay(this.attempt++, 250, 5000));
          this.ctx.markDirty(true);
          return;
        } else if (result === 'stale') {
          // Snapshot older than the buffered events: fetch a newer one soon.
          this.scheduleRetry(backoffDelay(this.attempt++, 250, 5000));
        }
        this.ctx.markDirty();
      },
      (error: unknown) => {
        if (generation !== this.generation || this.stopped) return;
        this.fetching = false;
        this.reason = 'snapshot-failed';
        const delay = retryDelay(error, this.attempt++);
        this.message = `Order book snapshot failed: ${errorMessage(error)}. Retrying in ${Math.ceil(delay / 1000)}s`;
        this.scheduleRetry(delay);
        this.ctx.markDirty();
      },
    );
  }

  private scheduleRetry(delay: number): void {
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.book.status === 'buffering') this.requestSnapshot();
    }, delay);
  }

  private invalidate(reason: OrderBookSyncReason, message: string): void {
    this.book.invalidate();
    this.resetAttempt();
    this.reason = reason;
    this.message = message;
    this.ctx.markDirty(true);
  }

  /** Abandons any in-flight snapshot or pending retry. */
  private resetAttempt(): void {
    this.generation++;
    this.fetching = false;
    this.attempt = 0;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }
}

import { DelayTracker } from './delayTracker';
import { orderBookStatus, tradeTapeStatus } from './dataStatus';
import type { ConnectionState } from './types';

describe('DelayTracker', () => {
  it('measures delay above the baseline, ignoring a constant clock offset', () => {
    let now = 1_000_000;
    const tracker = new DelayTracker(() => now);
    // The local clock is 5 s ahead of Binance and latency is ~50 ms: that's the baseline.
    tracker.observe(now - 5050);
    expect(tracker.delayMs).toBe(0);
    now += 1000;
    tracker.observe(now - 5060);
    expect(tracker.delayMs).toBe(10);
    // Events start arriving 4 s late (backlog).
    now += 1000;
    tracker.observe(now - 9050);
    expect(tracker.delayMs).toBe(4000);
    // Caught up again.
    now += 1000;
    tracker.observe(now - 5050);
    expect(tracker.delayMs).toBe(0);
  });
});

describe('delayed data counts as stale', () => {
  const open: ConnectionState = { status: 'open', host: 'wss://x', streamCount: 1, attempt: 0 };
  const NOW = 10_000;

  it('marks a live order book and trade tape stale when events are processed late', () => {
    const book = { status: 'live' as const, bids: [], asks: [], lastUpdateId: 1, syncReason: null, message: null, updatedAt: NOW };
    expect(orderBookStatus(book, open, NOW, 500).state).toBe('live');
    const status = orderBookStatus(book, open, NOW, 4200);
    expect(status.state).toBe('stale');
    expect(status.detail).toContain('delayed by 4.2s');
    expect(tradeTapeStatus({ status: 'live', trades: [], updatedAt: NOW }, open, NOW, 4200).state).toBe('stale');
  });
});

describe('DelayTracker — baseline window', () => {
  it('ignores samples older than five minutes, even after a long gap', () => {
    let now = 1_000_000;
    const tracker = new DelayTracker(() => now);
    tracker.observe(now - 50); // clock offset ~0
    // Machine sleeps for 10 minutes; the clock offset changes by +2 s meanwhile (e.g. NTP correction).
    now += 10 * 60_000;
    tracker.observe(now - 2050);
    // Only the new sample is in the window, so fresh events are not reported as delayed.
    expect(tracker.delayMs).toBe(0);
  });

  it('keeps samples inside the window', () => {
    let now = 1_000_000;
    const tracker = new DelayTracker(() => now);
    tracker.observe(now - 50);
    now += 4 * 60_000;
    tracker.observe(now - 2050);
    expect(tracker.delayMs).toBe(2000);
  });
});

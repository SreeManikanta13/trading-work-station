/**
 * Estimates how late stream events are being processed, from Binance event times.
 *
 * `receivedAt − eventTime` includes the clock difference between this machine and Binance plus
 * network latency, so the absolute value is meaningless. The lowest value seen over the last few
 * minutes is taken as the "no backlog" baseline; delay is the current value above that baseline.
 * A growing delay means events are queuing (busy main thread, slow network, or a backlog after
 * the tab was throttled).
 *
 * Limitation: if events are already delayed for the whole window, the baseline includes the delay.
 */
const BUCKET_MS = 30_000;
/** Samples older than this never affect the baseline. */
const WINDOW_MS = 5 * 60_000;

export class DelayTracker {
  private readonly now: () => number;
  private buckets: { start: number; min: number }[] = [];
  private latest = 0;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  observe(eventTime: number): void {
    const now = this.now();
    const offset = now - eventTime;
    const start = Math.floor(now / BUCKET_MS) * BUCKET_MS;
    // Expire by time, not by count: after a sleep or long disconnect, old samples (possibly with a
    // different clock offset) must not linger in the baseline.
    this.buckets = this.buckets.filter((b) => b.start > now - WINDOW_MS);
    const last = this.buckets[this.buckets.length - 1];
    if (last?.start === start) last.min = Math.min(last.min, offset);
    else this.buckets.push({ start, min: offset });
    const baseline = Math.min(...this.buckets.map((b) => b.min));
    this.latest = Math.max(0, offset - baseline);
  }

  /** Delay (ms) of the most recent event above the baseline. */
  get delayMs(): number {
    return this.latest;
  }
}

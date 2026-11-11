import { deferred, fakeRest, FakeStream, type Deferred } from '../../test/fakes';
import type { DepthSnapshot } from '../binance/schemas';
import { DepthFeed } from './depthFeed';

const STREAM = 'btcusdt@depth@100ms';

function depthEvent(U: number, u: number, b: [string, string][] = [], a: [string, string][] = []) {
  return { e: 'depthUpdate', E: Date.now(), s: 'BTCUSDT', U, u, b, a };
}

function snapshot(lastUpdateId: number): DepthSnapshot {
  return {
    lastUpdateId,
    bids: [['100.00000000', '1.00000000'], ['99.00000000', '2.00000000']],
    asks: [['101.00000000', '1.00000000'], ['102.00000000', '2.00000000']],
  };
}

function setup() {
  const stream = new FakeStream();
  const rest = fakeRest();
  const snapshots: Deferred<DepthSnapshot>[] = [];
  rest.getDepth.mockImplementation(() => {
    const d = deferred<DepthSnapshot>();
    snapshots.push(d);
    return d.promise;
  });
  const markDirty = vi.fn();
  const feed = new DepthFeed('BTCUSDT', { rest, stream, markDirty, observeEventTime: vi.fn() });
  feed.start();
  return { feed, stream, rest, snapshots, markDirty };
}

async function resolveSnapshot(d: Deferred<DepthSnapshot> | undefined, value: DepthSnapshot) {
  d?.resolve(value);
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('DepthFeed', () => {
  it('subscribes to the 100ms diff-depth stream', () => {
    const { stream } = setup();
    expect(stream.activeStreams).toEqual([STREAM]);
  });

  it('requests one snapshot after the first event and goes live once it is applied', async () => {
    const { feed, stream, rest, snapshots } = setup();
    expect(rest.getDepth).not.toHaveBeenCalled(); // nothing buffered yet

    stream.push(STREAM, depthEvent(10, 12));
    stream.push(STREAM, depthEvent(13, 14, [['100.00000000', '5.00000000']]));
    expect(rest.getDepth).toHaveBeenCalledTimes(1);
    expect(rest.getDepth).toHaveBeenCalledWith('BTCUSDT', 1000);
    expect(feed.view()).toMatchObject({ status: 'syncing', bids: [], asks: [] });

    await resolveSnapshot(snapshots[0], snapshot(12));
    const view = feed.view();
    expect(view.status).toBe('live');
    expect(view.lastUpdateId).toBe(14);
    expect(view.bids[0]).toEqual({ price: '100', quantity: '5.00000000' });
  });

  it('fetches a newer snapshot when the first one is older than the buffered events', async () => {
    const { feed, stream, snapshots } = setup();
    stream.push(STREAM, depthEvent(50, 55));
    await resolveSnapshot(snapshots[0], snapshot(40)); // stale
    expect(feed.view().status).toBe('syncing');
    expect(snapshots).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(400); // short retry delay
    expect(snapshots).toHaveLength(2);
    await resolveSnapshot(snapshots[1], snapshot(52));
    expect(feed.view().status).toBe('live');
  });

  it('drops the book on a sequence gap and resynchronises with a new snapshot', async () => {
    const { feed, stream, snapshots } = setup();
    stream.push(STREAM, depthEvent(10, 11));
    await resolveSnapshot(snapshots[0], snapshot(10));
    expect(feed.view().status).toBe('live');

    stream.push(STREAM, depthEvent(20, 21)); // 12–19 missing
    expect(feed.view()).toMatchObject({ status: 'syncing', bids: [], asks: [] });
    expect(feed.view().message).toContain('gap');
    expect(snapshots).toHaveLength(2);

    await resolveSnapshot(snapshots[1], snapshot(20));
    expect(feed.view()).toMatchObject({ status: 'live', lastUpdateId: 21 });
  });

  it('stops showing the book when the connection drops and recovers after reconnecting', async () => {
    const { feed, stream, snapshots } = setup();
    stream.push(STREAM, depthEvent(10, 11));
    await resolveSnapshot(snapshots[0], snapshot(10));

    feed.onConnectionEvent('lost');
    expect(feed.view()).toMatchObject({ status: 'syncing', bids: [], asks: [] });

    feed.onConnectionEvent('reopen');
    stream.push(STREAM, depthEvent(900, 905));
    expect(snapshots).toHaveLength(2);
    await resolveSnapshot(snapshots[1], snapshot(902));
    expect(feed.view()).toMatchObject({ status: 'live', lastUpdateId: 905 });
  });

  it('ignores a snapshot that arrives after the book was invalidated', async () => {
    const { feed, stream, snapshots } = setup();
    stream.push(STREAM, depthEvent(10, 11));
    feed.onConnectionEvent('lost'); // while the first snapshot is in flight
    await resolveSnapshot(snapshots[0], snapshot(10));
    expect(feed.view().status).toBe('syncing');

    stream.push(STREAM, depthEvent(30, 31));
    expect(snapshots).toHaveLength(2);
  });

  it('reports snapshot failures and retries with backoff', async () => {
    const { feed, stream, snapshots } = setup();
    stream.push(STREAM, depthEvent(10, 11));
    snapshots[0]?.reject(new Error('Network Error'));
    await vi.advanceTimersByTimeAsync(0);
    expect(feed.view().status).toBe('error');
    expect(feed.view().message).toContain('Network Error');
    expect(feed.view().bids).toEqual([]);

    await vi.advanceTimersByTimeAsync(1300); // ~1s backoff with jitter
    expect(snapshots).toHaveLength(2);
    await resolveSnapshot(snapshots[1], snapshot(10));
    expect(feed.view()).toMatchObject({ status: 'live', message: null });
  });

  it('ignores malformed events and events for another symbol', () => {
    const { feed, stream, rest } = setup();
    stream.push(STREAM, { e: 'depthUpdate', s: 'BTCUSDT', U: 'x' });
    stream.push(STREAM, null);
    stream.push(STREAM, { ...depthEvent(1, 2), s: 'ETHUSDT' });
    expect(feed.malformedEvents).toBe(3);
    expect(rest.getDepth).not.toHaveBeenCalled();
  });

  it('unsubscribes on stop and ignores late responses', async () => {
    const { feed, stream, snapshots, markDirty } = setup();
    stream.push(STREAM, depthEvent(10, 11));
    feed.stop();
    expect(stream.activeStreams).toEqual([]);
    markDirty.mockClear();
    await resolveSnapshot(snapshots[0], snapshot(10));
    expect(markDirty).not.toHaveBeenCalled();
  });
});

describe('DepthFeed — gap found while replaying the buffer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports the book as invalid (gap), publishing immediately', async () => {
    const { feed, stream, snapshots, markDirty } = setup();
    stream.push(STREAM, depthEvent(10, 11));
    stream.push(STREAM, depthEvent(20, 21)); // 12–19 missing inside the buffer
    markDirty.mockClear();
    await resolveSnapshot(snapshots[0], snapshot(10));

    expect(feed.view()).toMatchObject({ status: 'syncing', syncReason: 'gap', bids: [] });
    expect(markDirty).toHaveBeenCalledWith(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(snapshots).toHaveLength(2); // resynchronising
  });
});

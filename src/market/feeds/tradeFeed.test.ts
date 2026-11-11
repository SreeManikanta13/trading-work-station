import { fakeRest, FakeStream } from '../../test/fakes';
import type { AggTradeRest } from '../binance/schemas';
import { MAX_TRADES, TradeFeed } from './tradeFeed';

const STREAM = 'btcusdt@aggTrade';
const event = (id: number, m = false) => ({ e: 'aggTrade', E: id, s: 'BTCUSDT', a: id, p: '100.5', q: '0.1', T: id, m });
const rest = (id: number): AggTradeRest => ({ a: id, p: '100.5', q: '0.1', T: id, m: true });

function setup(history: AggTradeRest[] = []) {
  const stream = new FakeStream();
  const api = fakeRest();
  api.getAggTrades.mockResolvedValue(history);
  const feed = new TradeFeed('BTCUSDT', { rest: api, stream, markDirty: vi.fn(), observeEventTime: vi.fn() });
  feed.start();
  const tape = () => {
    const snap = feed.snapshot();
    if (snap.collection !== 'tradeTapes') throw new Error('unexpected');
    return snap.value;
  };
  return { feed, stream, api, tape };
}

describe('TradeFeed', () => {
  it('maps the maker flag to the aggressor side', async () => {
    const { stream, tape } = setup();
    await Promise.resolve();
    stream.push(STREAM, event(1, false));
    stream.push(STREAM, event(2, true));
    expect(tape().trades.map((t) => [t.id, t.side])).toEqual([
      [2, 'sell'], // buyer was maker → seller was the aggressor
      [1, 'buy'],
    ]);
  });

  it('merges REST history with stream trades without duplicates, newest first', async () => {
    const { stream, tape } = setup([rest(1), rest(2), rest(3)]);
    stream.push(STREAM, event(3));
    stream.push(STREAM, event(4));
    await vi.waitFor(() => {
      expect(tape().status).toBe('live');
    });
    expect(tape().trades.map((t) => t.id)).toEqual([4, 3, 2, 1]);
  });

  it(`keeps at most ${MAX_TRADES} trades`, async () => {
    const { stream, tape } = setup();
    await Promise.resolve();
    for (let id = 1; id <= MAX_TRADES + 50; id++) stream.push(STREAM, event(id));
    expect(tape().trades).toHaveLength(MAX_TRADES);
    expect(tape().trades[0]?.id).toBe(MAX_TRADES + 50);
  });

  it('marks the tape stale on disconnect and backfills from REST on reconnect', async () => {
    const { feed, api, tape } = setup([rest(1)]);
    await vi.waitFor(() => {
      expect(tape().status).toBe('live');
    });
    feed.onConnectionEvent('lost');
    expect(tape().status).toBe('stale');

    api.getAggTrades.mockResolvedValue([rest(1), rest(2)]);
    feed.onConnectionEvent('reopen');
    await vi.waitFor(() => {
      expect(tape().status).toBe('live');
    });
    expect(api.getAggTrades).toHaveBeenCalledTimes(2);
    expect(tape().trades.map((t) => t.id)).toEqual([2, 1]);
  });

  it('ignores malformed trade events', async () => {
    const { stream, tape } = setup();
    await Promise.resolve();
    stream.push(STREAM, { e: 'aggTrade', a: 'x' });
    stream.push(STREAM, 'garbage');
    expect(tape().trades).toEqual([]);
  });
});

describe('TradeFeed — connection loss during backfill', () => {
  it('does not mark the tape live when a pre-disconnect history request completes', async () => {
    const stream = new FakeStream();
    const api = fakeRest();
    let resolveHistory: (value: AggTradeRest[]) => void = () => undefined;
    api.getAggTrades.mockReturnValue(new Promise((resolve) => { resolveHistory = resolve; }));
    const feed = new TradeFeed('BTCUSDT', { rest: api, stream, markDirty: vi.fn(), observeEventTime: vi.fn() });
    feed.start();

    feed.onConnectionEvent('lost');
    resolveHistory([rest(1)]);
    await new Promise((r) => setTimeout(r, 0));
    const snap = feed.snapshot();
    expect(snap.collection === 'tradeTapes' && snap.value.status).toBe('stale');
  });
});

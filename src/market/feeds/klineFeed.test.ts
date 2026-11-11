import { fakeRest, FakeStream } from '../../test/fakes';
import type { KlineRest } from '../binance/schemas';
import { KlineFeed } from './klineFeed';

const STREAM = 'btcusdt@kline_1m';
const restKline = (minute: number, close: string): KlineRest => [minute * 60_000, '1', '2', '0.5', close, '10', minute * 60_000 + 59_999];
const klineEvent = (minute: number, close: string, interval = '1m') => ({
  e: 'kline',
  E: 1,
  s: 'BTCUSDT',
  k: { t: minute * 60_000, T: minute * 60_000 + 59_999, i: interval, o: '1', c: close, h: '2', l: '0.5', v: '10', x: false },
});

function setup(history: KlineRest[]) {
  const stream = new FakeStream();
  const api = fakeRest();
  api.getKlines.mockResolvedValue(history);
  const feed = new KlineFeed('BTCUSDT', { rest: api, stream, markDirty: vi.fn(), observeEventTime: vi.fn() });
  feed.start();
  const series = () => {
    const snap = feed.snapshot();
    if (snap.collection !== 'candles') throw new Error('unexpected');
    return snap.value;
  };
  return { feed, stream, api, series };
}

describe('KlineFeed', () => {
  it('loads 1m history and updates the forming candle from the stream', async () => {
    const { stream, api, series } = setup([restKline(1, '1.1'), restKline(2, '1.2')]);
    await vi.waitFor(() => {
      expect(series().historyVersion).toBe(1);
    });
    expect(api.getKlines).toHaveBeenCalledWith('BTCUSDT', '1m', 500);

    stream.push(STREAM, klineEvent(2, '1.25')); // same open time: replace
    stream.push(STREAM, klineEvent(3, '1.3')); // new candle: append
    stream.push(STREAM, klineEvent(3, '1.0', '5m')); // other interval: ignored
    expect(series().candles.map((c) => [c.time, c.close])).toEqual([
      [60, 1.1],
      [120, 1.25],
      [180, 1.3],
    ]);
    expect(series().historyVersion).toBe(1); // live updates don't bump the history version
  });

  it('applies stream updates received before the history arrived', async () => {
    const { stream, series } = setup([restKline(1, '1.1'), restKline(2, '1.2')]);
    stream.push(STREAM, klineEvent(2, '1.4'));
    await vi.waitFor(() => {
      expect(series().status).toBe('live');
    });
    expect(series().candles.at(-1)?.close).toBe(1.4);
  });

  it('reloads history after a reconnect to fill the gap', async () => {
    const { feed, api, series } = setup([restKline(1, '1.1')]);
    await vi.waitFor(() => {
      expect(series().historyVersion).toBe(1);
    });
    feed.onConnectionEvent('lost');
    expect(series().status).toBe('stale');

    api.getKlines.mockResolvedValue([restKline(1, '1.1'), restKline(2, '1.2'), restKline(3, '1.3')]);
    feed.onConnectionEvent('reopen');
    await vi.waitFor(() => {
      expect(series().historyVersion).toBe(2);
    });
    expect(series().candles).toHaveLength(3);
    expect(series().status).toBe('live');
  });
});

describe('KlineFeed — reloads and connection loss', () => {
  function manualSetup() {
    const stream = new FakeStream();
    const api = fakeRest();
    const pending: ((value: KlineRest[]) => void)[] = [];
    api.getKlines.mockImplementation(() => new Promise((resolve) => { pending.push(resolve); }));
    const feed = new KlineFeed('BTCUSDT', { rest: api, stream, markDirty: vi.fn(), observeEventTime: vi.fn() });
    feed.start();
    const series = () => {
      const snap = feed.snapshot();
      if (snap.collection !== 'candles') throw new Error('unexpected');
      return snap.value;
    };
    const flush = () => new Promise((r) => setTimeout(r, 0));
    return { feed, stream, pending, series, flush };
  }

  it('keeps live candles received while history is reloading after a reconnect', async () => {
    const { feed, stream, pending, series, flush } = manualSetup();
    pending[0]?.([restKline(1, '1.1'), restKline(2, '1.2')]);
    await flush();

    feed.onConnectionEvent('lost');
    feed.onConnectionEvent('reopen');
    stream.push(STREAM, klineEvent(3, '1.35')); // arrives during the reload
    pending[1]?.([restKline(1, '1.1'), restKline(2, '1.2'), restKline(3, '1.3')]); // older than the stream
    await flush();

    expect(series().candles.at(-1)).toMatchObject({ time: 180, close: 1.35 });
  });

  it('does not mark the chart live when a pre-disconnect history request completes', async () => {
    const { feed, pending, series, flush } = manualSetup();
    feed.onConnectionEvent('lost');
    pending[0]?.([restKline(1, '1.1')]);
    await flush();
    expect(series().status).toBe('stale');
  });
});

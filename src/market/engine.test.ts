import { create } from 'zustand';
import { fakeRest, FakeStream } from '../test/fakes';
import { MarketDataEngine } from './engine';
import { initialMarketDataState, type MarketDataState } from './store';

function setup() {
  const stream = new FakeStream();
  const rest = fakeRest();
  const store = create<MarketDataState>()(() => initialMarketDataState());
  const setState = vi.spyOn(store, 'setState');
  const engine = new MarketDataEngine({ rest, stream, store, flushIntervalMs: 250, releaseDelayMs: 3000 });
  return { engine, stream, rest, store, setState };
}

const depthEvent = (symbol: string, U: number, u: number) => ({ e: 'depthUpdate', E: 1, s: symbol, U, u, b: [], a: [] });
const trade = (id: number) => ({ e: 'aggTrade', E: 1, s: 'BTCUSDT', a: id, p: '100.0', q: '1.0', T: id, m: false });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('MarketDataEngine — subscriptions', () => {
  it('shares one feed and one stream subscription between watchers of the same data', () => {
    const { engine, stream, rest } = setup();
    const releaseA = engine.watchOrderBook('BTCUSDT');
    const releaseB = engine.watchOrderBook('BTCUSDT');
    engine.watchTrades('BTCUSDT');

    expect(stream.subscribeCalls).toEqual(['btcusdt@depth@100ms', 'btcusdt@aggTrade']);
    expect(rest.getAggTrades).toHaveBeenCalledTimes(1);
    releaseA();
    releaseB();
  });

  it('keeps a feed alive until the last watcher leaves, plus a short grace period', () => {
    const { engine, stream } = setup();
    const releaseA = engine.watchOrderBook('BTCUSDT');
    const releaseB = engine.watchOrderBook('BTCUSDT');

    releaseA();
    vi.advanceTimersByTime(5000);
    expect(stream.activeStreams).toEqual(['btcusdt@depth@100ms']);

    releaseB();
    vi.advanceTimersByTime(2999);
    expect(stream.activeStreams).toEqual(['btcusdt@depth@100ms']);
    vi.advanceTimersByTime(1);
    expect(stream.activeStreams).toEqual([]);
    expect(engine.activeFeedKeys).toEqual([]);
  });

  it('reuses a feed that is watched again during the grace period', () => {
    const { engine, stream } = setup();
    engine.watchOrderBook('BTCUSDT')();
    vi.advanceTimersByTime(1000);
    engine.watchOrderBook('BTCUSDT');
    vi.advanceTimersByTime(10_000);
    expect(stream.subscribeCalls).toEqual(['btcusdt@depth@100ms']);
    expect(stream.activeStreams).toEqual(['btcusdt@depth@100ms']);
  });

  it('moves the subscription when a cluster changes symbol', () => {
    const { engine, stream } = setup();
    const release = engine.watchOrderBook('BTCUSDT');
    release(); // cluster switched: the panel releases BTC…
    engine.watchOrderBook('ETHUSDT'); // …and watches ETH
    vi.advanceTimersByTime(3000);
    expect(stream.activeStreams).toEqual(['ethusdt@depth@100ms']);
  });

  it('subscribes one ticker stream per watchlist symbol, shared across watchlists', () => {
    const { engine, stream, rest } = setup();
    engine.watchTickers(['BTCUSDT', 'ETHUSDT']);
    engine.watchTickers(['ETHUSDT', 'SOLUSDT']);
    expect(stream.activeStreams.sort()).toEqual(['btcusdt@ticker', 'ethusdt@ticker', 'solusdt@ticker']);
    vi.advanceTimersByTime(50);
    expect(rest.getTickers24h).toHaveBeenCalledTimes(1); // one batched REST snapshot
    expect(rest.getTickers24h).toHaveBeenCalledWith(['BTCUSDT', 'ETHUSDT', 'SOLUSDT']);
  });
});

describe('MarketDataEngine — publishing', () => {
  it('batches many stream messages into one store update per flush interval', () => {
    const { engine, stream, store, setState } = setup();
    engine.watchTrades('BTCUSDT');
    vi.advanceTimersByTime(250);
    setState.mockClear();

    for (let id = 1; id <= 50; id++) stream.push('btcusdt@aggTrade', trade(id));
    expect(setState).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);
    expect(setState).toHaveBeenCalledTimes(1);
    expect(store.getState().tradeTapes.BTCUSDT?.trades).toHaveLength(50);
  });

  it('removes data from the store when a feed stops', () => {
    const { engine, stream, store } = setup();
    const release = engine.watchTrades('BTCUSDT');
    stream.push('btcusdt@aggTrade', trade(1));
    vi.advanceTimersByTime(250);
    expect(store.getState().tradeTapes.BTCUSDT).toBeDefined();

    release();
    vi.advanceTimersByTime(3250);
    expect(store.getState().tradeTapes.BTCUSDT).toBeUndefined();
  });

  it('forwards connection loss to feeds so order books stop being shown as live', async () => {
    const { engine, stream, rest, store } = setup();
    rest.getDepth.mockResolvedValue({ lastUpdateId: 10, bids: [['1', '1']], asks: [['2', '1']] });
    engine.watchOrderBook('BTCUSDT');
    stream.push('btcusdt@depth@100ms', depthEvent('BTCUSDT', 10, 11));
    await vi.advanceTimersByTimeAsync(250);
    expect(store.getState().orderBooks.BTCUSDT?.status).toBe('live');

    stream.emit('lost');
    await vi.advanceTimersByTimeAsync(250);
    expect(store.getState().orderBooks.BTCUSDT).toMatchObject({ status: 'syncing', bids: [], asks: [] });
  });

  it('loads precision for chart-only workspaces too', () => {
    const { engine, rest } = setup();
    engine.watchCandles('BTCUSDT');
    expect(rest.getExchangeInfo).toHaveBeenCalledTimes(1);
  });

  it('loads symbol precision from exchangeInfo once', async () => {
    const { engine, rest, store } = setup();
    rest.getExchangeInfo.mockResolvedValue({
      symbols: [
        {
          symbol: 'AVAXUSDT',
          filters: [
            { filterType: 'PRICE_FILTER', tickSize: '0.00100000' },
            { filterType: 'LOT_SIZE', stepSize: '0.01000000' },
          ],
        },
      ],
    });
    engine.watchOrderBook('AVAXUSDT');
    engine.watchTrades('AVAXUSDT');
    await vi.advanceTimersByTimeAsync(0);
    expect(rest.getExchangeInfo).toHaveBeenCalledTimes(1);
    expect(store.getState().precision.AVAXUSDT).toEqual({ priceDecimals: 3, quantityDecimals: 2 });
  });
});

describe('MarketDataEngine — invalidation', () => {
  it('publishes an invalidated order book immediately, not on the next throttled flush', async () => {
    const { engine, stream, rest, store } = setup();
    rest.getDepth.mockReturnValueOnce(Promise.resolve({ lastUpdateId: 10, bids: [['1', '1']], asks: [['2', '1']] }));
    engine.watchOrderBook('BTCUSDT');
    stream.push('btcusdt@depth@100ms', depthEvent('BTCUSDT', 10, 11));
    await vi.advanceTimersByTimeAsync(250);
    expect(store.getState().orderBooks.BTCUSDT?.status).toBe('live');

    stream.push('btcusdt@depth@100ms', depthEvent('BTCUSDT', 20, 21)); // gap
    // No timers advanced: the invalid state is already visible.
    expect(store.getState().orderBooks.BTCUSDT).toMatchObject({ status: 'syncing', syncReason: 'gap', bids: [] });
  });
});

describe('MarketDataEngine — dispose', () => {
  it('cancels pending ticker batches and precision retries, and ignores late responses', async () => {
    const { engine, rest, store, setState } = setup();
    rest.getExchangeInfo.mockRejectedValueOnce(new Error('offline'));
    engine.watchTickers(['BTCUSDT']); // schedules a 50 ms ticker batch and requests precision
    await vi.advanceTimersByTimeAsync(0); // precision fails → retry scheduled
    engine.dispose();
    setState.mockClear();

    await vi.advanceTimersByTimeAsync(120_000);
    expect(rest.getTickers24h).not.toHaveBeenCalled();
    expect(rest.getExchangeInfo).toHaveBeenCalledTimes(1);
    expect(setState).not.toHaveBeenCalled();
    expect(store.getState().precision).toEqual({});
    engine.watchOrderBook('BTCUSDT')(); // no-op after dispose
    expect(engine.activeFeedKeys).toEqual([]);
  });
});

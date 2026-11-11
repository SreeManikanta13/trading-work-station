import { FakeWebSocket } from '../../test/fakes';
import { BinanceStreamClient, type ConnectionEvent } from './streamClient';

const HOSTS = ['wss://primary.test', 'wss://fallback.test'];

function createClient(overrides: Partial<ConstructorParameters<typeof BinanceStreamClient>[0]> = {}) {
  const events: ConnectionEvent[] = [];
  const client = new BinanceStreamClient({
    hosts: HOSTS,
    WebSocket: FakeWebSocket,
    reconnectJitterMs: 0,
    sendIntervalMs: 250,
    ...overrides,
  });
  client.onConnectionEvent((event) => events.push(event));
  return { client, events };
}

/** Lets the microtask-based reconcile and the async URL provider run. */
async function settle(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeWebSocket.instances = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('BinanceStreamClient — subscriptions', () => {
  it('opens one combined-stream connection with each stream once, however many handlers it has', async () => {
    const { client } = createClient();
    client.subscribe('btcusdt@depth@100ms', () => undefined);
    client.subscribe('btcusdt@depth@100ms', () => undefined);
    client.subscribe('btcusdt@aggTrade', () => undefined);
    await settle();

    expect(FakeWebSocket.instances).toHaveLength(1);
    const ws = FakeWebSocket.latest();
    expect(ws.url.startsWith('wss://primary.test/stream?streams=')).toBe(true);
    expect(ws.streams).toEqual(['btcusdt@depth@100ms', 'btcusdt@aggTrade']);
  });

  it('delivers combined-stream payloads to every handler of that stream', async () => {
    const { client } = createClient();
    const a = vi.fn();
    const b = vi.fn();
    const other = vi.fn();
    client.subscribe('btcusdt@ticker', a);
    client.subscribe('btcusdt@ticker', b);
    client.subscribe('ethusdt@ticker', other);
    await settle();
    FakeWebSocket.latest().open();
    FakeWebSocket.latest().receive({ stream: 'btcusdt@ticker', data: { c: '1' } });

    expect(a).toHaveBeenCalledWith({ c: '1' });
    expect(b).toHaveBeenCalledWith({ c: '1' });
    expect(other).not.toHaveBeenCalled();
  });

  it('batches subscriptions made in the same tick into one SUBSCRIBE and never resubscribes', async () => {
    const { client } = createClient();
    client.subscribe('btcusdt@ticker', () => undefined);
    await settle();
    const ws = FakeWebSocket.latest();
    ws.open();

    client.subscribe('ethusdt@depth@100ms', () => undefined);
    client.subscribe('ethusdt@aggTrade', () => undefined);
    client.subscribe('btcusdt@ticker', () => undefined); // already subscribed
    await settle();

    expect(ws.sentMessages).toEqual([
      { method: 'SUBSCRIBE', params: ['ethusdt@depth@100ms', 'ethusdt@aggTrade'], id: 1 },
    ]);
    expect([...client.subscribedStreams].sort()).toEqual(['btcusdt@ticker', 'ethusdt@aggTrade', 'ethusdt@depth@100ms']);
  });

  it('unsubscribes only when the last handler for a stream is removed', async () => {
    const { client } = createClient();
    const releaseA = client.subscribe('btcusdt@aggTrade', () => undefined);
    const releaseB = client.subscribe('btcusdt@aggTrade', () => undefined);
    client.subscribe('btcusdt@ticker', () => undefined);
    await settle();
    const ws = FakeWebSocket.latest();
    ws.open();

    releaseA();
    await settle();
    expect(ws.sent).toHaveLength(0);

    releaseB();
    releaseB(); // releasing twice is harmless
    await settle();
    expect(ws.sentMessages).toEqual([{ method: 'UNSUBSCRIBE', params: ['btcusdt@aggTrade'], id: 1 }]);
  });

  it('switches a cluster symbol with one UNSUBSCRIBE and one SUBSCRIBE', async () => {
    const { client } = createClient();
    const release = client.subscribe('btcusdt@depth@100ms', () => undefined);
    await settle();
    const ws = FakeWebSocket.latest();
    ws.open();

    release();
    client.subscribe('ethusdt@depth@100ms', () => undefined);
    await settle(250);

    expect(ws.sentMessages.map((m) => [m.method, m.params])).toEqual([
      ['UNSUBSCRIBE', ['btcusdt@depth@100ms']],
      ['SUBSCRIBE', ['ethusdt@depth@100ms']],
    ]);
  });

  it('sends control messages no faster than the configured interval', async () => {
    const { client } = createClient();
    client.subscribe('a@ticker', () => undefined);
    await settle();
    const ws = FakeWebSocket.latest();
    ws.open();

    for (const name of ['b', 'c', 'd']) {
      client.subscribe(`${name}@ticker`, () => undefined);
      await settle(); // separate ticks → separate messages
    }
    expect(ws.sent).toHaveLength(1);
    await settle(250);
    expect(ws.sent).toHaveLength(2);
    await settle(250);
    expect(ws.sent).toHaveLength(3);
  });

  it('closes the connection when no streams are needed', async () => {
    const { client, events } = createClient();
    const release = client.subscribe('btcusdt@ticker', () => undefined);
    await settle();
    const ws = FakeWebSocket.latest();
    ws.open();
    release();
    await settle();

    expect(ws.readyState).toBe(FakeWebSocket.CLOSED);
    expect(events).toEqual(['open', 'lost']);
    await settle(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1); // no reconnect
  });
});

describe('BinanceStreamClient — reconnects', () => {
  it('reconnects with backoff and resubscribes everything through the new URL', async () => {
    const { client, events } = createClient();
    const releaseTicker = client.subscribe('btcusdt@ticker', () => undefined);
    await settle();
    FakeWebSocket.latest().open();

    FakeWebSocket.latest().drop();
    expect(events).toEqual(['open', 'lost']);

    // Subscriptions change while disconnected.
    releaseTicker();
    client.subscribe('ethusdt@aggTrade', () => undefined);
    await settle();
    expect(FakeWebSocket.instances).toHaveLength(1);

    await settle(1000); // first retry after ~1s
    expect(FakeWebSocket.instances).toHaveLength(2);
    const ws = FakeWebSocket.latest();
    expect(ws.streams).toEqual(['ethusdt@aggTrade']);
    ws.open();
    await settle();
    expect(events).toEqual(['open', 'lost', 'reopen']);
    expect(ws.sent).toHaveLength(0); // nothing to SUBSCRIBE: the URL carried the streams
  });

  it('backs off exponentially between failed attempts', async () => {
    const { client } = createClient({ hosts: ['wss://only.test'] });
    client.subscribe('btcusdt@ticker', () => undefined);
    await settle();
    FakeWebSocket.latest().drop(); // attempt 1 fails
    await settle(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    await settle(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    FakeWebSocket.latest().drop(); // attempt 2 fails → wait 2s
    await settle(1999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    await settle(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
  });

  it('switches to the market-data-only host after repeated connection failures', async () => {
    const { client } = createClient({ failuresBeforeHostSwitch: 2 });
    client.subscribe('btcusdt@ticker', () => undefined);
    await settle();
    FakeWebSocket.latest().drop();
    await settle(1000);
    FakeWebSocket.latest().drop();
    await settle(2000);

    const urls = FakeWebSocket.instances.map((ws) => new URL(ws.url).host);
    expect(urls).toEqual(['primary.test', 'primary.test', 'fallback.test']);
    expect(client.currentHost).toBe('wss://fallback.test');
  });

  it('reconnects immediately when the server announces a shutdown', async () => {
    const { client, events } = createClient();
    client.subscribe('btcusdt@ticker', () => undefined);
    await settle();
    FakeWebSocket.latest().open();
    FakeWebSocket.latest().receive({ stream: '!serverShutdown', data: { e: 'serverShutdown', E: 1 } });
    await settle();

    expect(events).toEqual(['open', 'lost']);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it('reconnects when no data arrives for the silence timeout', async () => {
    const { client } = createClient({ silenceTimeoutMs: 30_000 });
    client.subscribe('btcusdt@ticker', () => undefined);
    await settle();
    FakeWebSocket.latest().open();
    await settle(20_000);
    FakeWebSocket.latest().receive({ stream: 'btcusdt@ticker', data: {} }); // resets the timer
    await settle(20_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    await settle(10_001);
    await settle(); // the reconnect completes asynchronously after the timer fires
    expect(FakeWebSocket.instances).toHaveLength(2);
  });
});

describe('BinanceStreamClient — malformed input', () => {
  it('drops malformed messages and isolates failing handlers', async () => {
    const { client } = createClient();
    const failing = vi.fn(() => {
      throw new Error('boom');
    });
    const healthy = vi.fn();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    client.subscribe('btcusdt@ticker', failing);
    client.subscribe('btcusdt@ticker', healthy);
    await settle();
    const ws = FakeWebSocket.latest();
    ws.open();

    ws.receive('not json');
    ws.receive({ unexpected: true });
    ws.receive({ stream: 'btcusdt@ticker', data: { c: '1' } });

    expect(client.malformedMessages).toBe(2);
    expect(healthy).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it('logs rejected SUBSCRIBE requests without treating them as data', async () => {
    const { client } = createClient();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    client.subscribe('btcusdt@ticker', () => undefined);
    await settle();
    FakeWebSocket.latest().open();
    FakeWebSocket.latest().receive({ result: null, id: 1 });
    // Documented error shapes: top-level code/msg, with or without an id.
    FakeWebSocket.latest().receive({ code: 2, msg: 'Invalid request: too many parameters', id: 2 });
    FakeWebSocket.latest().receive({ code: 3, msg: 'Invalid JSON: expected value at line 1 column 1' });

    expect(warn).toHaveBeenCalledWith('Binance stream request 2 failed (code 2): Invalid request: too many parameters');
    expect(warn).toHaveBeenCalledWith(
      'Binance stream request (no id) failed (code 3): Invalid JSON: expected value at line 1 column 1',
    );
    expect(client.malformedMessages).toBe(0);
  });
});

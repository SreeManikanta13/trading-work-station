/**
 * End-to-end tests of the panels with the real market data engine, feeds, REST client and
 * stream client. REST responses are real Binance responses recorded in fixtures/binance.json;
 * WebSocket traffic is Binance-format events pushed through a fake socket.
 */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import axios, { type AxiosAdapter } from 'axios';
import { App } from '../App';
import { BinanceRestClient } from '../market/binance/restClient';
import { BinanceStreamClient } from '../market/binance/streamClient';
import { MarketDataEngine, setMarketData } from '../market/engine';
import { useMarketDataStore } from '../market/store';
import { initialWorkspaceData, useWorkspaceStore } from '../workspace/store';
import type { PanelProps } from '../panels/types';
import { FakeWebSocket } from './fakes';
import fixtures from './fixtures/binance.json';

vi.mock('../panels/ChartPanel', () => ({
  ChartPanel: ({ symbol }: PanelProps) => <div>chart {symbol}</div>,
}));

interface DepthFixture {
  lastUpdateId: number;
  bids: string[][];
  asks: string[][];
}
const depthFixtures = fixtures.depth as Record<string, DepthFixture>;
const btcSnapshot = depthFixtures.BTCUSDT;
if (!btcSnapshot) throw new Error('fixture missing');
const BTC_SNAPSHOT: DepthFixture = btcSnapshot;
const btcTicker = fixtures.tickers24h.find((t) => t.symbol === 'BTCUSDT');
if (!btcTicker) throw new Error('fixture missing');

let restCalls: string[] = [];
/** Overrides for depth snapshots (e.g. a newer lastUpdateId for a resync). */
let depthOverride: Partial<Record<string, DepthFixture>> = {};

const adapter: AxiosAdapter = (config) => {
  const url = new URL(config.url ?? '');
  const params = (config.params ?? {}) as Record<string, string>;
  restCalls.push(`${url.pathname}${params.symbol ? `?${params.symbol}` : ''}`);
  const symbol = params.symbol ?? '';
  const data: Record<string, unknown> = {
    '/api/v3/exchangeInfo': fixtures.exchangeInfo,
    '/api/v3/ticker/24hr': fixtures.tickers24h,
    '/api/v3/depth': depthOverride[symbol] ?? depthFixtures[symbol],
    '/api/v3/aggTrades': (fixtures.aggTrades as Record<string, unknown>)[symbol] ?? [],
    '/api/v3/klines': (fixtures.klines as Record<string, unknown>)[symbol] ?? [],
  };
  return Promise.resolve({ data: data[url.pathname], status: 200, statusText: 'OK', headers: {}, config });
};

const tickerEvent = (t: (typeof fixtures.tickers24h)[number], lastPrice = t.lastPrice) => ({
  e: '24hrTicker', E: Date.now(), s: t.symbol, c: lastPrice, P: t.priceChangePercent,
  q: t.quoteVolume, h: t.highPrice, l: t.lowPrice,
});
const depthEvent = (s: string, U: number, u: number, b: string[][] = [], a: string[][] = []) => ({
  e: 'depthUpdate', E: Date.now(), s, U, u, b, a,
});
const aggTrade = (s: string, a: number, p: string, q: string, m: boolean) => ({
  e: 'aggTrade', E: Date.now(), s, a, p, q, f: a, l: a, T: Date.now(), m, M: true,
});

function panel(name: string) {
  return screen.getByRole('region', { name });
}
function badge(panelName: string) {
  return within(panel(panelName)).getByRole('status', { name: /^Data status/ });
}
async function connected(): Promise<FakeWebSocket> {
  await waitFor(() => {
    expect(FakeWebSocket.instances.length).toBeGreaterThan(0);
  });
  const ws = FakeWebSocket.latest();
  act(() => {
    ws.open();
  });
  return ws;
}
function push(ws: FakeWebSocket, stream: string, data: unknown) {
  act(() => {
    ws.receive({ stream, data });
  });
}
/** Brings the BTCUSDT order book to live state using the recorded snapshot. */
async function syncBtcBook(ws: FakeWebSocket) {
  const L = BTC_SNAPSHOT.lastUpdateId;
  push(ws, 'btcusdt@depth@100ms', depthEvent('BTCUSDT', L - 2, L + 1));
  await waitFor(() => {
    expect(badge('Order Book – Majors')).toHaveTextContent('Live');
  });
}

let teardown: () => void = () => undefined;

afterEach(() => {
  cleanup();
  teardown();
});

beforeEach(() => {
  FakeWebSocket.instances = [];
  restCalls = [];
  depthOverride = {};
  localStorage.clear();
  useWorkspaceStore.setState(initialWorkspaceData());
  const store = useMarketDataStore;
  const stream = new BinanceStreamClient({
    WebSocket: FakeWebSocket,
    reconnectJitterMs: 0,
    sendIntervalMs: 10,
    onStatus: (connection) => {
      store.setState({ connection });
    },
  });
  const rest = new BinanceRestClient({ http: axios.create({ adapter }) });
  const engine = new MarketDataEngine({ rest, stream, store, flushIntervalMs: 20, releaseDelayMs: 30 });
  setMarketData(engine);
  teardown = () => {
    engine.dispose();
    stream.dispose();
  };
});

describe('live data in the panels', () => {
  it('subscribes once per stream for the default workspace', async () => {
    render(<App />);
    const ws = await connected();
    const streams = ws.streams;
    expect(new Set(streams).size).toBe(streams.length); // no duplicates
    expect(streams).toEqual(
      expect.arrayContaining(['btcusdt@ticker', 'btcusdt@depth@100ms', 'btcusdt@aggTrade', 'bnbusdt@depth@100ms']),
    );
    expect(screen.getByText(/Connected · stream\.binance\.com/)).toBeInTheDocument();
  });

  it('shows live tickers in the watchlist with exchange precision', async () => {
    render(<App />);
    const ws = await connected();
    for (const t of fixtures.tickers24h) push(ws, `${t.symbol.toLowerCase()}@ticker`, tickerEvent(t));
    push(ws, 'btcusdt@ticker', tickerEvent(btcTicker, '74012.34000000'));

    const watchlist = panel('Watchlist – Majors');
    await waitFor(() => {
      expect(within(watchlist).getByText('74,012.34')).toBeInTheDocument();
    });
    await waitFor(() => {
      expect(badge('Watchlist – Majors')).toHaveTextContent('Live');
    });
  });

  it('only shows the order book as live after snapshot synchronisation', async () => {
    render(<App />);
    const ws = await connected();
    const bookPanel = 'Order Book – Majors';

    // Connected, but no depth event or snapshot yet: not live, no levels.
    await waitFor(() => {
      expect(badge(bookPanel)).toHaveTextContent('Syncing');
    });
    expect(within(panel(bookPanel)).queryByRole('table')).not.toBeInTheDocument();
    expect(restCalls).not.toContain('/api/v3/depth?BTCUSDT');

    await syncBtcBook(ws);
    expect(restCalls).toContain('/api/v3/depth?BTCUSDT');
    const bestBid = BTC_SNAPSHOT.bids[0]?.[0] ?? '';
    expect(within(panel(bookPanel)).getByText(Number(bestBid).toLocaleString('en-US', { minimumFractionDigits: 2 }))).toBeInTheDocument();
    expect(within(panel(bookPanel)).getByLabelText('Spread')).toHaveTextContent(/Spread \d+\.\d{2} · (<0\.01|\d+\.\d{2}) bps/);
  });

  it('applies depth updates in order, removing zero-quantity levels', async () => {
    render(<App />);
    const ws = await connected();
    await syncBtcBook(ws);
    const L = BTC_SNAPSHOT.lastUpdateId;
    const bestAsk = BTC_SNAPSHOT.asks[0]?.[0] ?? '';
    const formatted = Number(bestAsk).toLocaleString('en-US', { minimumFractionDigits: 2 });
    expect(within(panel('Order Book – Majors')).getByText(formatted)).toBeInTheDocument();

    push(ws, 'btcusdt@depth@100ms', depthEvent('BTCUSDT', L + 2, L + 2, [], [[bestAsk, '0.00000000']]));
    await waitFor(() => {
      expect(within(panel('Order Book – Majors')).queryByText(formatted)).not.toBeInTheDocument();
    });
  });

  it('marks the book invalid on a sequence gap and resynchronises', async () => {
    render(<App />);
    const ws = await connected();
    await syncBtcBook(ws);
    const L = BTC_SNAPSHOT.lastUpdateId;

    depthOverride = { BTCUSDT: { ...BTC_SNAPSHOT, lastUpdateId: L + 50 } };
    push(ws, 'btcusdt@depth@100ms', depthEvent('BTCUSDT', L + 40, L + 45)); // L+2..L+39 missing
    await waitFor(() => {
      expect(restCalls.filter((c) => c === '/api/v3/depth?BTCUSDT')).toHaveLength(2);
    });
    // The new snapshot (L+50) is newer than the buffered event, so the book recovers after the next event.
    push(ws, 'btcusdt@depth@100ms', depthEvent('BTCUSDT', L + 46, L + 51));
    await waitFor(() => {
      expect(badge('Order Book – Majors')).toHaveTextContent('Live');
    });
  });

  it('shows the gap as invalid while the resync is pending', async () => {
    render(<App />);
    const ws = await connected();
    await syncBtcBook(ws);
    const L = BTC_SNAPSHOT.lastUpdateId;
    depthOverride = { BTCUSDT: { ...BTC_SNAPSHOT, lastUpdateId: L } }; // stale on purpose: keeps it unsynchronised
    push(ws, 'btcusdt@depth@100ms', depthEvent('BTCUSDT', L + 40, L + 45));
    await waitFor(() => {
      expect(badge('Order Book – Majors')).toHaveTextContent('Invalid');
    });
    expect(within(panel('Order Book – Majors')).getByText('Order book out of sync')).toBeInTheDocument();
    expect(within(panel('Order Book – Majors')).queryByRole('table')).not.toBeInTheDocument();
  });

  it('shows the latest trades first, merging REST history with the stream', async () => {
    render(<App />);
    const ws = await connected();
    const history = fixtures.aggTrades.BTCUSDT;
    const newest = history[history.length - 1];
    if (!newest) throw new Error('fixture missing');
    push(ws, 'btcusdt@aggTrade', aggTrade('BTCUSDT', newest.a + 1, '74100.00000000', '0.50000000', true));

    const tape = panel('Trade Tape – Majors');
    await waitFor(() => {
      expect(within(tape).getAllByRole('row').length).toBeGreaterThan(history.length);
    });
    const firstRow = within(tape).getAllByRole('row')[1]; // [0] is the header
    expect(firstRow).toHaveTextContent('74,100.00');
    expect(firstRow).toHaveTextContent('Sell'); // buyer was maker → sell aggressor
    await waitFor(() => {
      expect(badge('Trade Tape – Majors')).toHaveTextContent('Live');
    });
  });

  it('moves subscriptions with the cluster symbol and shares streams between clusters', async () => {
    const user = userEvent.setup();
    render(<App />);
    const ws = await connected();
    await waitFor(() => {
      expect(screen.getByText(/Connected/)).toBeInTheDocument();
    });

    // Exchange cluster switches from BNB to BTC, which Majors already streams: nothing new to subscribe.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Exchange symbol' }), 'BTCUSDT');
    await waitFor(() => {
      expect(ws.sentMessages).toContainEqual(expect.objectContaining({ method: 'UNSUBSCRIBE' }));
    });
    const sentAfterShare = ws.sentMessages;
    expect(sentAfterShare.filter((m) => m.method === 'SUBSCRIBE')).toEqual([]);
    expect(sentAfterShare.flatMap((m) => m.params)).toEqual(expect.arrayContaining(['bnbusdt@depth@100ms']));

    // Majors moves to ETH; BTC depth stays because Exchange still uses it, BTC trades go.
    await user.selectOptions(screen.getByRole('combobox', { name: 'Majors symbol' }), 'ETHUSDT');
    await waitFor(() => {
      expect(ws.sentMessages.some((m) => m.method === 'SUBSCRIBE' && m.params.includes('ethusdt@depth@100ms'))).toBe(true);
      expect(ws.sentMessages.some((m) => m.method === 'UNSUBSCRIBE' && m.params.includes('btcusdt@aggTrade'))).toBe(true);
    });
    const unsubscribed = ws.sentMessages.filter((m) => m.method === 'UNSUBSCRIBE').flatMap((m) => m.params);
    expect(unsubscribed).not.toContain('btcusdt@depth@100ms');
    expect(panelSymbols('Exchange')).toEqual(['BTCUSDT', 'BTCUSDT']);
    expect(panelSymbols('Majors')).toEqual(['ETHUSDT', 'ETHUSDT', 'ETHUSDT', 'ETHUSDT']);
  });

  it('distinguishes reconnecting and recovers after the connection returns', async () => {
    render(<App />);
    const ws = await connected();
    await syncBtcBook(ws);

    act(() => {
      ws.drop();
    });
    await waitFor(() => {
      expect(badge('Order Book – Majors')).toHaveTextContent('Reconnecting');
    });
    expect(within(panel('Order Book – Majors')).queryByRole('table')).not.toBeInTheDocument();
    expect(badge('Trade Tape – Majors')).toHaveTextContent('Reconnecting');
    expect(screen.getByText(/Reconnecting · stream\.binance\.com/)).toBeInTheDocument();

    // reconnecting-websocket retries after ~1s; the new connection resubscribes via its URL.
    await waitFor(
      () => {
        expect(FakeWebSocket.instances).toHaveLength(2);
      },
      { timeout: 3000 },
    );
    const ws2 = FakeWebSocket.latest();
    expect(ws2.streams).toContain('btcusdt@depth@100ms');
    act(() => {
      ws2.open();
    });
    // Connected again, but the book needs a fresh synchronisation before it is live.
    await waitFor(() => {
      expect(badge('Order Book – Majors')).toHaveTextContent('Syncing');
    });
    depthOverride = { BTCUSDT: { ...BTC_SNAPSHOT, lastUpdateId: BTC_SNAPSHOT.lastUpdateId + 1000 } };
    push(ws2, 'btcusdt@depth@100ms', depthEvent('BTCUSDT', BTC_SNAPSHOT.lastUpdateId + 999, BTC_SNAPSHOT.lastUpdateId + 1001));
    await waitFor(() => {
      expect(badge('Order Book – Majors')).toHaveTextContent('Live');
    });
  });
});

function panelSymbols(clusterName: string): string[] {
  return screen
    .getAllByRole('region')
    .filter((p) => p.getAttribute('aria-label')?.endsWith(`– ${clusterName}`))
    .map((p) => within(p).getByRole<HTMLSelectElement>('combobox', { name: /symbol$/ }).value);
}

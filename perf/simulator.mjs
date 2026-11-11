/**
 * Simulated Binance market-data server for load tests: REST routes and the combined-stream
 * WebSocket, both served through Playwright. It keeps the authoritative order book for each
 * symbol, so the app's displayed book can be checked for exact correctness at the end.
 */
import { readFileSync } from 'node:fs';

const fixtures = JSON.parse(readFileSync(new URL('../src/test/fixtures/binance.json', import.meta.url), 'utf8'));

const decimals = (step) => (step.split('.')[1] ?? '').replace(/0+$/, '').length;
const INFO = Object.fromEntries(
  fixtures.exchangeInfo.symbols.map((s) => [
    s.symbol,
    {
      price: decimals(s.filters.find((f) => f.filterType === 'PRICE_FILTER').tickSize),
      qty: decimals(s.filters.find((f) => f.filterType === 'LOT_SIZE').stepSize),
    },
  ]),
);

/** Back-dates event times (E) to simulate a processing/network backlog. */
let eventDelayMs = 0;
const eventTime = () => Date.now() - eventDelayMs;

/** Deterministic PRNG so runs are comparable. */
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

class SymbolMarket {
  constructor(symbol, rand) {
    this.symbol = symbol;
    this.rand = rand;
    const ticker = fixtures.tickers24h.find((t) => t.symbol === symbol);
    this.ticker = ticker;
    this.dp = INFO[symbol].price;
    this.qp = INFO[symbol].qty;
    this.tick = 10 ** -this.dp;
    this.mid = Number(ticker.lastPrice);
    this.updateId = 1_000_000;
    this.tradeId = 5_000_000;
    // Price grid: level k (1..LEVELS) below/above the mid. Keys are fixed-decimal strings.
    this.bids = new Map();
    this.asks = new Map();
    for (let k = 1; k <= 300; k++) {
      this.bids.set(this.price(-k), this.qty());
      this.asks.set(this.price(k - 1 + 1), this.qty());
    }
  }

  price(k) {
    return (Math.round(this.mid / this.tick) * this.tick + k * this.tick).toFixed(this.dp);
  }

  qty() {
    const q = Math.max(10 ** -this.qp, this.rand() ** 3 * (this.qp >= 3 ? 5 : 5000));
    return q.toFixed(this.qp);
  }

  /** One diff-depth event with `changes` level changes per side (some deletions). */
  depthEvent(changes) {
    const b = [];
    const a = [];
    for (let i = 0; i < changes; i++) {
      for (const [side, out, sign] of [[this.bids, b, -1], [this.asks, a, 1]]) {
        const k = 1 + Math.floor(this.rand() ** 2 * 120);
        const p = this.price(sign * k);
        const q = this.rand() < 0.15 ? (0).toFixed(this.qp) : this.qty();
        if (Number(q) === 0) side.delete(p);
        else side.set(p, q);
        out.push([p, q]);
      }
    }
    const U = this.updateId + 1;
    this.updateId += 2 * changes;
    return { e: 'depthUpdate', E: eventTime(), s: this.symbol, U, u: this.updateId, b, a };
  }

  snapshot() {
    const sorted = (m, dir) => [...m].sort((x, y) => dir * (Number(x[0]) - Number(y[0])));
    return { lastUpdateId: this.updateId, bids: sorted(this.bids, -1).slice(0, 1000), asks: sorted(this.asks, 1).slice(0, 1000) };
  }

  top(n) {
    const s = this.snapshot();
    return { bids: s.bids.slice(0, n), asks: s.asks.slice(0, n) };
  }

  trade() {
    this.tradeId++;
    const p = (this.mid + (this.rand() - 0.5) * 20 * this.tick).toFixed(this.dp);
    return { e: 'aggTrade', E: eventTime(), s: this.symbol, a: this.tradeId, p, q: this.qty(), f: 1, l: 1, T: Date.now(), m: this.rand() < 0.5, M: true };
  }

  tickerEvent() {
    const t = this.ticker;
    this.mid *= 1 + (this.rand() - 0.5) * 0.0002;
    return { e: '24hrTicker', E: eventTime(), s: this.symbol, c: this.mid.toFixed(this.dp), P: t.priceChangePercent, q: t.quoteVolume, h: t.highPrice, l: t.lowPrice };
  }

  kline() {
    const t = Math.floor(Date.now() / 60_000) * 60_000;
    const c = this.mid.toFixed(this.dp);
    return { e: 'kline', E: eventTime(), s: this.symbol, k: { t, T: t + 59_999, i: '1m', o: c, c, h: c, l: c, v: '12.5', x: false } };
  }

  klines(limit) {
    const now = Math.floor(Date.now() / 60_000) * 60_000;
    const rows = [];
    let p = this.mid;
    for (let i = limit - 1; i >= 0; i--) {
      const o = p;
      p *= 1 + (this.rand() - 0.5) * 0.002;
      const t = now - i * 60_000;
      rows.push([t, o.toFixed(this.dp), Math.max(o, p).toFixed(this.dp), Math.min(o, p).toFixed(this.dp), p.toFixed(this.dp), '10', t + 59_999, '0', 1, '0', '0', '0']);
    }
    return rows;
  }
}

/**
 * Workload per second: tickers 1/s per subscribed symbol, depth every `depthIntervalMs` with
 * `depthChanges` changes per side, `tradesPerSecond` aggregate trades per symbol, klines every 2 s.
 */
export class Simulator {
  constructor({ depthIntervalMs = 100, depthChanges = 20, tradesPerSecond = 100, seed = 42 } = {}) {
    this.config = { depthIntervalMs, depthChanges, tradesPerSecond };
    this.rand = rng(seed);
    this.markets = new Map();
    this.sockets = [];
    this.subscriptions = new Set();
    this.paused = false;
    this.counts = { depthSnapshots: {}, messagesSent: 0, depthEvents: 0, trades: 0 };
  }

  market(symbol) {
    if (!this.markets.has(symbol)) this.markets.set(symbol, new SymbolMarket(symbol, this.rand));
    return this.markets.get(symbol);
  }

  async attach(page) {
    await page.route('https://data-api.binance.vision/**', (route) => this.handleRest(route));
    await page.routeWebSocket(/binance/, (ws) => this.handleSocket(ws));
  }

  handleRest(route) {
    const url = new URL(route.request().url());
    const symbol = url.searchParams.get('symbol');
    let body;
    switch (url.pathname) {
      case '/api/v3/exchangeInfo': body = fixtures.exchangeInfo; break;
      case '/api/v3/ticker/24hr': body = fixtures.tickers24h; break;
      case '/api/v3/depth':
        this.counts.depthSnapshots[symbol] = (this.counts.depthSnapshots[symbol] ?? 0) + 1;
        body = this.market(symbol).snapshot();
        break;
      case '/api/v3/aggTrades': body = Array.from({ length: 100 }, () => this.market(symbol).trade()).map(({ a, p, q, T, m }) => ({ a, p, q, f: 1, l: 1, T, m, M: true })); break;
      case '/api/v3/klines': body = this.market(symbol).klines(500); break;
      default: body = [];
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  }

  handleSocket(ws) {
    const subs = new Set(new URL(ws.url()).searchParams.get('streams').split('/').filter(Boolean));
    const socket = { ws, subs, timers: [] };
    this.sockets.push(socket);
    this.syncSubscriptions();
    ws.onMessage((raw) => {
      const msg = JSON.parse(raw);
      if (msg.method === 'SUBSCRIBE') msg.params.forEach((s) => subs.add(s));
      if (msg.method === 'UNSUBSCRIBE') msg.params.forEach((s) => subs.delete(s));
      this.syncSubscriptions();
      ws.send(JSON.stringify({ result: null, id: msg.id }));
    });
    const send = (stream, data) => {
      ws.send(JSON.stringify({ stream, data }));
      this.counts.messagesSent++;
    };
    const each = (suffix, fn) => {
      for (const stream of subs) if (stream.endsWith(suffix)) fn(stream, this.market(stream.split('@')[0].toUpperCase()));
    };
    const { depthIntervalMs, depthChanges, tradesPerSecond } = this.config;
    const tradeBatch = Math.max(1, Math.round(tradesPerSecond / 20));
    socket.timers.push(
      setInterval(() => !this.paused && each('@depth@100ms', (s, m) => { send(s, m.depthEvent(depthChanges)); this.counts.depthEvents++; }), depthIntervalMs),
      setInterval(() => !this.paused && each('@aggTrade', (s, m) => { for (let i = 0; i < tradeBatch; i++) { send(s, m.trade()); this.counts.trades++; } }), 50),
      setInterval(() => !this.paused && each('@ticker', (s, m) => send(s, m.tickerEvent())), 1000),
      setInterval(() => !this.paused && each('@kline_1m', (s, m) => send(s, m.kline())), 2000),
    );
    ws.onClose(() => {
      socket.timers.forEach(clearInterval);
      this.sockets = this.sockets.filter((x) => x !== socket);
      this.syncSubscriptions();
    });
  }

  syncSubscriptions() {
    this.subscriptions = new Set(this.sockets.flatMap((s) => [...s.subs]));
  }

  setEventDelay(ms) {
    eventDelayMs = ms;
  }

  async dropConnections() {
    for (const s of [...this.sockets]) await s.ws.close();
  }

  stop() {
    for (const s of this.sockets) s.timers.forEach(clearInterval);
  }
}

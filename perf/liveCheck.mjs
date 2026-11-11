/**
 * Live check against real Binance Spot production data (see README "Verifying live data").
 *
 *   npm run live-check [-- --seconds=20 --headed --url=http://localhost:5173/]
 *
 * Starts the dev server (unless --url is given), opens the default workspace and checks that:
 *  - the WebSocket connects and stream messages arrive;
 *  - every order book reaches Live (snapshot synchronisation) and stays Live;
 *  - each book's update id advances, best bid < best ask, and the top of book is close to
 *    Binance's REST bookTicker fetched at the same moment;
 *  - the watchlist, trade tape and charts are Live, with recent trades.
 * Exits with status 1 if any check fails. Uses HTTPS_PROXY for the browser when set.
 */
import { chromium } from 'playwright';
import { startApp } from './server.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? 'true']));
const SECONDS = Number(args.seconds ?? 20);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const app = args.url ? null : await startApp({ mode: 'dev' });
const url = args.url ?? app.url;
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const browser = await chromium.launch({ headless: args.headed === undefined, ...(proxy && { proxy }) });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });

const snapshots = {};
const ws = { opened: [], frames: 0, errors: [] };
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('requestfinished', (r) => {
  const u = new URL(r.url());
  if (u.pathname === '/api/v3/depth') snapshots[u.searchParams.get('symbol')] = (snapshots[u.searchParams.get('symbol')] ?? 0) + 1;
});
page.on('websocket', (socket) => {
  if (!socket.url().includes('binance')) return;
  ws.opened.push(new URL(socket.url()).host);
  socket.on('framereceived', () => { ws.frames++; });
  socket.on('socketerror', (e) => ws.errors.push(String(e)));
});

const badges = () => page.$$eval('section[aria-label]', (els) => Object.fromEntries(els.map((e) => {
  const b = e.querySelector('[role=status][aria-label^="Data status"]');
  return [e.getAttribute('aria-label'), { state: b?.getAttribute('data-state'), detail: b?.getAttribute('title') }];
})));
const books = () => page.$$eval('section[aria-label^="Order Book"]', (els) => els.map((e) => {
  const cells = (side) => [...(e.querySelector(`[role=row][data-side=${side}]`)?.querySelectorAll('[role=cell]') ?? [])].map((c) => Number(c.textContent.replace(/,/g, '')));
  const symbol = e.querySelector('select[aria-label$="symbol"]')?.value;
  return { panel: e.getAttribute('aria-label'), symbol, bid: cells('bid')[0], ask: cells('ask')[0] };
}));
const updateId = (detail) => Number(/update id (\d+)/.exec(detail ?? '')?.[1] ?? NaN);

const failures = [];
const report = {};
try {
  await page.goto(url);
  // 1. All order books reach Live.
  const start = Date.now();
  let allLive = false;
  while (Date.now() - start < 45_000) {
    const b = await badges();
    const bookStates = Object.entries(b).filter(([k]) => k.startsWith('Order Book')).map(([, v]) => v.state);
    if (bookStates.length > 0 && bookStates.every((s) => s === 'live')) { allLive = true; break; }
    await sleep(500);
  }
  report.secondsToLive = allLive ? Math.round((Date.now() - start) / 100) / 10 : null;
  if (!allLive) {
    failures.push(`order books did not reach Live within 45 s (WebSocket hosts tried: ${[...new Set(ws.opened)].join(', ') || 'none'}; frames received: ${ws.frames}; status bar: "${(await page.textContent('footer'))?.trim()}")`);
  } else {
    // 2. Observe: books stay live and update ids advance.
    const first = await badges();
    const framesBefore = ws.frames;
    let droppedOut = 0;
    for (let i = 0; i < SECONDS; i++) {
      await sleep(1000);
      const b = await badges();
      droppedOut += Object.entries(b).filter(([k, v]) => k.startsWith('Order Book') && v.state !== 'live').length;
    }
    const last = await badges();
    report.streamMessagesPerSecond = Math.round((ws.frames - framesBefore) / SECONDS);
    if (report.streamMessagesPerSecond < 1) failures.push('no stream messages during the observation window');
    if (droppedOut > 0) failures.push(`order books were not Live in ${droppedOut} one-second samples during the window`);
    report.books = [];
    const shown = await books();
    const rest = await page.evaluate(async (symbols) => Promise.all(symbols.map(async (s) => {
      const r = await fetch(`https://data-api.binance.vision/api/v3/ticker/bookTicker?symbol=${s}`);
      return r.json();
    })), shown.map((b) => b.symbol));
    shown.forEach((b, i) => {
      const t = rest[i];
      const mid = (Number(t.bidPrice) + Number(t.askPrice)) / 2;
      const deviation = Math.max(Math.abs(b.bid - Number(t.bidPrice)), Math.abs(b.ask - Number(t.askPrice))) / mid;
      const idStart = updateId(first[b.panel]?.detail);
      const idEnd = updateId(last[b.panel]?.detail);
      report.books.push({ symbol: b.symbol, bestBid: b.bid, bestAsk: b.ask, restBid: Number(t.bidPrice), restAsk: Number(t.askPrice), deviationPct: Math.round(deviation * 1e5) / 1e3, updateIdAdvancedBy: idEnd - idStart });
      if (!(b.bid < b.ask)) failures.push(`${b.symbol}: best bid ${b.bid} is not below best ask ${b.ask}`);
      if (!(deviation < 0.005)) failures.push(`${b.symbol}: top of book differs from REST bookTicker by ${(deviation * 100).toFixed(3)}%`);
      if (!(idEnd > idStart)) failures.push(`${b.symbol}: book update id did not advance (${idStart} → ${idEnd})`);
    });
    // 3. Other panels.
    for (const [panel, v] of Object.entries(last)) {
      if (!panel.startsWith('Order Book') && v.state !== 'live') failures.push(`${panel}: ${v.state} (${v.detail})`);
    }
    report.depthSnapshotRequests = snapshots;
    const resyncs = Object.entries(snapshots).filter(([, n]) => n > 1);
    if (resyncs.length) report.note = `resynchronised after a gap or reconnect: ${resyncs.map(([s, n]) => `${s} ×${n - 1}`).join(', ')} (allowed; the books recovered)`;
  }
} catch (error) {
  failures.push(`error: ${error.message}`);
}
if (pageErrors.length) failures.push(`page errors: ${pageErrors.slice(0, 3).join(' | ')}`);
report.webSocketHosts = [...new Set(ws.opened)];
await browser.close();
await app?.close();

console.log(JSON.stringify(report, null, 2));
if (failures.length) {
  console.error(`\nLIVE CHECK FAILED (${failures.length}):\n${failures.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
console.error('\nLive check passed: real Binance data, all order books synchronised and Live.');
process.exit(0);

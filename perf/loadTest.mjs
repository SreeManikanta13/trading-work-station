/**
 * Browser load test for the workstation. See PERF.md.
 *
 *   npm run build && npx vite preview --port 4173   (in another terminal)
 *   npm run perf -- --scenario=busy --cpu=1 --seconds=30
 *
 * Options: --scenario=busy|stress30  --cpu=<throttle factor>  --seconds=<measure window>
 *          --trades=<aggTrades/s per symbol>  --url=<app url>  --no-reliability
 */
import { chromium } from 'playwright';
import { Simulator } from './simulator.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? 'true']));
const SCENARIO = args.scenario ?? 'busy';
const CPU = Number(args.cpu ?? 1);
const SECONDS = Number(args.seconds ?? 30);
const TRADES = Number(args.trades ?? 100);
const URL_ = args.url ?? 'http://localhost:4173/';
const RELIABILITY = args['no-reliability'] === undefined && SCENARIO === 'busy';

// ------------------------------------------------------------------ workspaces

function workspace(id, name, clusters, panels) {
  const lg = panels.map((p) => ({ i: p.id, x: p.x, y: p.y, w: p.w, h: p.h }));
  const md = lg.map((it) => ({ ...it, x: Math.min(11, Math.round(it.x / 2)), w: Math.max(1, Math.round(it.w / 2)) }));
  let y = 0;
  const sm = [...lg].sort((a, b) => a.y - b.y || a.x - b.x).map((it) => { const r = { ...it, x: 0, w: 1, y }; y += it.h; return r; });
  return {
    id, name,
    screens: [{ id: `${id}-s1`, name: 'Main' }],
    clusters: clusters.map(([cid, cname, symbol], i) => ({ id: cid, name: cname, symbol, color: ['#2563eb', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#4d7c0f', '#9333ea', '#475569'][i % 8] })),
    panels: panels.map(({ id: pid, type, clusterId }) => ({ id: pid, type, clusterId, screenId: `${id}-s1` })),
    layouts: { lg, md, sm },
  };
}

function busyWorkspace() {
  const symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
  const clusters = symbols.map((s, i) => [`c${i}`, `Cluster ${s.slice(0, 3)}`, s]);
  const panels = [{ id: 'wl', type: 'watchlist', clusterId: 'c0', x: 0, y: 0, w: 6, h: 32 }];
  symbols.forEach((_, i) => {
    const x = 6 + i * 6;
    panels.push({ id: `chart${i}`, type: 'chart', clusterId: `c${i}`, x, y: 0, w: 6, h: 12 });
    panels.push({ id: `book${i}`, type: 'orderBook', clusterId: `c${i}`, x, y: 12, w: 6, h: 12 });
    panels.push({ id: `trades${i}`, type: 'trades', clusterId: `c${i}`, x, y: 24, w: 6, h: 8 });
  });
  return workspace('perf-busy', 'Perf busy', clusters, panels);
}

function stressWorkspace() {
  const symbols = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'AVAXUSDT', 'LINKUSDT'];
  const clusters = symbols.map((s, i) => [`c${i}`, `C ${s.slice(0, 4)}`, s]);
  const panels = [];
  const add = (id, type, clusterId) => {
    const n = panels.length;
    panels.push({ id, type, clusterId, x: (n % 6) * 4, y: Math.floor(n / 6) * 7, w: 4, h: 7 });
  };
  for (let w = 0; w < 3; w++) add(`wl${w}`, 'watchlist', `c${w}`);
  symbols.forEach((_, i) => {
    add(`chart${i}`, 'chart', `c${i}`);
    add(`book${i}`, 'orderBook', `c${i}`);
    add(`trades${i}`, 'trades', `c${i}`);
  });
  return workspace('perf-stress', 'Perf stress 30', clusters, panels);
}

const altWorkspace = workspace('perf-alt', 'Perf alt', [['a0', 'Alt', 'ADAUSDT']], [
  { id: 'altchart', type: 'chart', clusterId: 'a0', x: 0, y: 0, w: 12, h: 20 },
  { id: 'altbook', type: 'orderBook', clusterId: 'a0', x: 12, y: 0, w: 6, h: 20 },
]);

const main = SCENARIO === 'stress30' ? stressWorkspace() : busyWorkspace();

// ------------------------------------------------------------------- helpers

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

async function heapMB(cdp) {
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  return round(usedSize / 1024 / 1024);
}

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await fn()) return Date.now() - start;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function bookBadges(page) {
  return page.$$eval('section[aria-label^="Order Book"]', (els) => els.map((e) => e.querySelector('[role=status][aria-label^="Data status"]')?.getAttribute('data-state')));
}

/** Compares every displayed order book (top 25 levels per side) with the simulator's book. */
async function checkIntegrity(page, sim, ws) {
  const results = [];
  for (const cluster of ws.clusters) {
    if (!ws.panels.some((p) => p.clusterId === cluster.id && p.type === 'orderBook')) continue;
    const shown = await page.$eval(`section[aria-label="Order Book – ${cluster.name}"]`, (el) => {
      const read = (side) => [...el.querySelectorAll(`[role=row][data-side=${side}]`)].map((r) => [...r.querySelectorAll('[role=cell]')].slice(0, 2).map((c) => c.textContent.replace(/,/g, '')));
      return { bids: read('bid'), asks: read('ask') };
    });
    // Only levels that fit in the panel are rendered: compare every rendered row with the
    // simulator's best levels in the same positions.
    const expected = sim.market(cluster.symbol).top(25);
    let mismatches = 0;
    let compared = 0;
    for (const side of ['bids', 'asks']) {
      if (shown[side].length === 0) mismatches++; // a live book must show levels
      shown[side].forEach((row, i) => {
        const [p, q] = expected[side][i] ?? [];
        compared++;
        if (p === undefined || Number(row[0]) !== Number(p) || Number(row[1]) !== Number(q)) mismatches++;
      });
    }
    results.push({ symbol: cluster.symbol, levelsCompared: compared, mismatches });
  }
  return results;
}

// ---------------------------------------------------------------------- main

const sim = new Simulator({ tradesPerSecond: TRADES });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const cdp = await page.context().newCDPSession(page);
if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
await sim.attach(page);

await page.addInitScript(({ state }) => {
  if (!sessionStorage.getItem('perf-seeded')) {
    localStorage.setItem('market-workstation:workspaces', JSON.stringify({ state, version: 1 }));
    sessionStorage.setItem('perf-seeded', '1');
  }
  const perf = { frames: [], longTasks: [], lag: [], storeUpdates: 0, mutations: {}, measuring: false };
  window.__perf = perf;
  let last = performance.now();
  const frame = (t) => { if (perf.measuring) perf.frames.push(t - last); last = t; requestAnimationFrame(frame); };
  requestAnimationFrame(frame);
  new PerformanceObserver((list) => { if (perf.measuring) list.getEntries().forEach((e) => perf.longTasks.push(e.duration)); }).observe({ type: 'longtask', buffered: false });
  let expected = performance.now() + 50;
  setInterval(() => { const now = performance.now(); if (perf.measuring) perf.lag.push(Math.max(0, now - expected)); expected = now + 50; }, 50);
}, { state: { workspaces: [main, altWorkspace], activeWorkspaceId: main.id } });

const t0 = Date.now();
await page.goto(`${URL_}?diagnostics`);
await waitFor(() => page.evaluate(() => Boolean(window.__MWS__)), 10_000, 'diagnostics');
const timeToLive = await waitFor(async () => (await bookBadges(page)).every((s) => s === 'live'), 30_000, 'all order books live');
console.log(`[${SCENARIO}] cpu x${CPU}, ${main.panels.length} panels, all books live after ${timeToLive} ms (page load ${Date.now() - t0} ms)`);

await sleep(5000); // warm-up
const heapStart = await heapMB(cdp);
await page.evaluate(() => {
  const perf = window.__perf;
  window.__MWS__.marketStore.subscribe(() => { if (perf.measuring) perf.storeUpdates++; });
  document.querySelectorAll('section[aria-label]').forEach((el) => {
    const name = el.getAttribute('aria-label');
    perf.mutations[name] = 0;
    new MutationObserver(() => { if (perf.measuring) perf.mutations[name]++; }).observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  perf.renders0 = { ...(window.__MWS_RENDERS__ ?? {}) };
  perf.measuring = true;
});
const sentBefore = { ...sim.counts };
await sleep(SECONDS * 1000);
const raw = await page.evaluate(() => {
  const p = window.__perf;
  p.measuring = false;
  const now = window.__MWS_RENDERS__ ?? {};
  p.renders = Object.fromEntries(Object.keys(now).map((k) => [k, now[k] - (p.renders0[k] ?? 0)]));
  return p;
});
const heapEnd = await heapMB(cdp);

const frames = raw.frames.slice().sort((a, b) => a - b);
const lag = raw.lag.slice().sort((a, b) => a - b);
const perPanel = Object.fromEntries(Object.entries(raw.mutations).map(([k, v]) => [k, round(v / SECONDS)]));
const metrics = {
  scenario: SCENARIO,
  cpuThrottle: CPU,
  panels: main.panels.length,
  measureSeconds: SECONDS,
  inboundMessagesPerSecond: round((sim.counts.messagesSent - sentBefore.messagesSent) / SECONDS),
  depthEventsPerSecond: round((sim.counts.depthEvents - sentBefore.depthEvents) / SECONDS),
  tradesPerSecond: round((sim.counts.trades - sentBefore.trades) / SECONDS),
  fps: round(1000 / (raw.frames.reduce((a, b) => a + b, 0) / raw.frames.length)),
  frameP95ms: round(pct(frames, 95)),
  framesOver50msPct: round((100 * frames.filter((f) => f > 50).length) / frames.length),
  longTasks: raw.longTasks.length,
  longTaskMaxMs: round(Math.max(0, ...raw.longTasks)),
  longTaskTotalMsPerSecond: round(raw.longTasks.reduce((a, b) => a + b, 0) / SECONDS),
  eventLoopLagP95ms: round(pct(lag, 95)),
  eventLoopLagMaxMs: round(lag[lag.length - 1] ?? 0),
  storeUpdatesPerSecond: round(raw.storeUpdates / SECONDS),
  reactRendersPerSecond: Object.fromEntries(Object.entries(raw.renders).sort().map(([k, v]) => [k, round(v / SECONDS)])),
  domUpdatesPerSecondByPanel: perPanel,
  heapMB: { afterWarmup: heapStart, afterMeasure: heapEnd },
};

// Integrity: stop the feed, let the last batch publish, compare every visible book.
sim.paused = true;
await sleep(1500);
metrics.integrity = await checkIntegrity(page, sim, main);
metrics.depthSnapshotRequests = { ...sim.counts.depthSnapshots };
sim.paused = false;

if (RELIABILITY) {
  const rel = {};
  const ms = () => page.evaluate(() => window.__MWS__.workspaceStore.getState());
  const expectedFeeds = (ws) => {
    const keys = new Set();
    for (const p of ws.panels) {
      const sym = ws.clusters.find((c) => c.id === p.clusterId).symbol;
      if (p.type === 'watchlist') ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'AVAXUSDT', 'LINKUSDT', 'DOTUSDT'].forEach((s) => keys.add(`ticker:${s}`));
      if (p.type === 'orderBook') keys.add(`depth:${sym}`);
      if (p.type === 'trades') keys.add(`trades:${sym}`);
      if (p.type === 'chart') keys.add(`candles:${sym}`);
    }
    return [...keys].sort();
  };

  // 1. Rapid workspace switching, ending on the alt workspace.
  for (let i = 0; i < 7; i++) {
    await page.evaluate((id) => window.__MWS__.workspaceStore.getState().switchWorkspace(id), i % 2 === 0 ? altWorkspace.id : main.id);
    await sleep(150);
  }
  await sleep(4000);
  const feedsAfterSwitch = await page.evaluate(() => window.__MWS__.activeFeeds().sort());
  rel.switchToAlt = { feedsMatchWorkspace: JSON.stringify(feedsAfterSwitch) === JSON.stringify(expectedFeeds(altWorkspace)), feeds: feedsAfterSwitch, streams: [...sim.subscriptions].sort() };
  await page.evaluate((id) => window.__MWS__.workspaceStore.getState().switchWorkspace(id), main.id);
  await waitFor(async () => (await bookBadges(page)).every((s) => s === 'live'), 20_000, 'books live after switching back');
  await sleep(4000);
  const feedsBack = await page.evaluate(() => window.__MWS__.activeFeeds().sort());
  rel.switchBack = { feedsMatchWorkspace: JSON.stringify(feedsBack) === JSON.stringify(expectedFeeds(main)), streamCount: sim.subscriptions.size };

  // 2. Removing a cluster's last order book and trade tape unsubscribes their streams.
  await page.evaluate(() => { const s = window.__MWS__.workspaceStore.getState(); s.removePanel('book2'); s.removePanel('trades2'); });
  await sleep(4000);
  rel.removePanels = {
    depthStreamRemoved: !sim.subscriptions.has('solusdt@depth@100ms'),
    tradeStreamRemoved: !sim.subscriptions.has('solusdt@aggTrade'),
    chartStreamKept: sim.subscriptions.has('solusdt@kline_1m'),
  };

  // 3. Restoration: reload the page; the edited workspace must come back exactly.
  const before = JSON.stringify((await ms()).workspaces);
  await page.reload();
  await waitFor(() => page.evaluate(() => Boolean(window.__MWS__)), 10_000, 'diagnostics after reload');
  rel.reloadRestoresWorkspace = JSON.stringify((await ms()).workspaces) === before;
  await waitFor(async () => (await bookBadges(page)).every((s) => s === 'live'), 20_000, 'books live after reload');

  // 4. Dropped connection: books leave Live, resynchronise with one new snapshot each, and match again.
  const snapshotsBefore = { ...sim.counts.depthSnapshots };
  await sim.dropConnections();
  await sleep(300);
  const duringDrop = await bookBadges(page);
  const resyncMs = await waitFor(async () => (await bookBadges(page)).every((s) => s === 'live'), 20_000, 'books live after reconnect');
  sim.paused = true;
  await sleep(1500);
  rel.reconnect = {
    badgesDuringDrop: duringDrop,
    resyncMs,
    newSnapshots: Object.fromEntries(Object.entries(sim.counts.depthSnapshots).map(([k, v]) => [k, v - (snapshotsBefore[k] ?? 0)])),
    integrityAfter: await checkIntegrity(page, sim, { ...main, panels: main.panels.filter((p) => p.id !== 'book2' && p.id !== 'trades2') }),
  };
  // 5. Backlog: events arriving 5 s late must turn live data stale ("delayed"), then recover.
  sim.paused = false;
  sim.setEventDelay(5000);
  await sleep(2500);
  const delayedBadges = await page.$$eval('section[aria-label] [role=status][aria-label^="Data status"]', (els) => els.map((e) => e.getAttribute('data-state')));
  const footerDelayed = await page.textContent('footer');
  sim.setEventDelay(0);
  await sleep(2500);
  const recoveredBadges = await page.$$eval('section[aria-label] [role=status][aria-label^="Data status"]', (els) => els.map((e) => e.getAttribute('data-state')));
  rel.delayedData = {
    badgesWhileDelayed: [...new Set(delayedBadges)],
    statusBarShowsDelay: /delayed \d/.test(footerDelayed),
    badgesAfterRecovery: [...new Set(recoveredBadges)],
  };
  metrics.reliability = rel;
}

metrics.pageErrors = pageErrors;
sim.stop();
await browser.close();
console.log(JSON.stringify(metrics, null, 2));
process.exit(0);

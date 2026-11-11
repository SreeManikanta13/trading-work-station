/**
 * Browser load test for the workstation. See PERF.md.
 *
 *   npm run perf -- --scenario=busy --cpu=1 --seconds=30
 *
 * Builds the app and serves it with `vite preview` automatically (pass --url to test a server
 * you started yourself).
 * Options: --scenario=busy|stress30  --cpu=<throttle factor>  --seconds=<measure window>
 *          --trades=<aggTrades/s per symbol>  --url=<app url>  --no-reliability
 *
 * Exits with status 1 if any correctness or reliability check fails (order book integrity,
 * resyncs, page errors, workspace/reconnect/delay checks). Performance numbers never fail the run.
 */
import { chromium } from 'playwright';
import { startApp } from './server.mjs';
import { Simulator } from './simulator.mjs';
import { altWorkspace, busyWorkspace, stressWorkspace } from './workspaces.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')).map(([k, v]) => [k, v ?? 'true']));
const SCENARIO = args.scenario ?? 'busy';
const CPU = Number(args.cpu ?? 1);
const SECONDS = Number(args.seconds ?? 30);
const TRADES = Number(args.trades ?? 100);
const app = args.url ? null : await startApp({ mode: 'preview' });
const URL_ = args.url ?? app.url;
const RELIABILITY = args['no-reliability'] === undefined && SCENARIO === 'busy';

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
const heapSamples = [];
for (let elapsed = 0; elapsed < SECONDS; ) {
  const step = Math.min(30, SECONDS - elapsed);
  await sleep(step * 1000);
  elapsed += step;
  if (SECONDS > 30) heapSamples.push([elapsed, await heapMB(cdp)]);
}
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
  heapMB: { afterWarmup: heapStart, afterMeasure: heapEnd, samples: heapSamples },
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
await app?.close();

// Correctness and reliability are pass/fail; performance metrics are informational only.
const failures = [];
for (const r of metrics.integrity) {
  if (r.mismatches > 0) failures.push(`order book ${r.symbol}: ${r.mismatches} rendered levels differ from the simulator`);
}
for (const [symbol, n] of Object.entries(metrics.depthSnapshotRequests)) {
  if (n !== 1) failures.push(`order book ${symbol}: ${n} snapshot requests during the run (expected 1; more means a gap or resync)`);
}
if (pageErrors.length > 0) failures.push(`${pageErrors.length} page error(s): ${pageErrors.slice(0, 3).join(' | ')}`);
const rel = metrics.reliability;
if (rel) {
  if (!rel.switchToAlt.feedsMatchWorkspace) failures.push('workspace switch: running feeds do not match the alt workspace');
  if (!rel.switchBack.feedsMatchWorkspace) failures.push('workspace switch back: running feeds do not match the main workspace');
  for (const [check, ok] of Object.entries(rel.removePanels)) if (!ok) failures.push(`panel removal: ${check} failed`);
  if (!rel.reloadRestoresWorkspace) failures.push('reload did not restore the workspace exactly');
  if (!rel.reconnect.badgesDuringDrop.every((s) => s === 'reconnecting')) failures.push(`reconnect: books showed ${rel.reconnect.badgesDuringDrop.join(', ')} during the drop (expected reconnecting)`);
  for (const r of rel.reconnect.integrityAfter) {
    const snapshots = rel.reconnect.newSnapshots[r.symbol] ?? 0;
    if (snapshots !== 1) failures.push(`reconnect: ${r.symbol} made ${snapshots} snapshot requests (expected 1)`);
    if (r.mismatches > 0) failures.push(`reconnect: ${r.symbol} has ${r.mismatches} mismatched levels after resync`);
  }
  const d = rel.delayedData;
  if (d.badgesWhileDelayed.join() !== 'stale' || !d.statusBarShowsDelay) failures.push(`delayed data not flagged (badges: ${d.badgesWhileDelayed.join(', ')}, status bar delay shown: ${d.statusBarShowsDelay})`);
  if (d.badgesAfterRecovery.join() !== 'live') failures.push(`delayed data did not recover (badges: ${d.badgesAfterRecovery.join(', ')})`);
}
metrics.failures = failures;

console.log(JSON.stringify(metrics, null, 2));
if (failures.length > 0) {
  console.error(`\nFAILED (${failures.length}):\n${failures.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}
console.error('\nAll correctness and reliability checks passed.');
process.exit(0);

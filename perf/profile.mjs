/**
 * CPU profile of the busy scenario (PERF.md): runs the simulator, records a V8 CPU profile for
 * `--seconds`, and prints the functions with the most self time.
 *   npm run perf:profile -- --seconds=15 [--cpu=4]
 * Builds and serves the app automatically unless --url is given. For readable function names,
 * profile an unminified build: `npx vite build --minify false --outDir dist-profile`, serve it
 * with `npx vite preview --outDir dist-profile`, and pass its --url.
 */
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { startApp } from './server.mjs';
import { Simulator } from './simulator.mjs';
import { busyWorkspace } from './workspaces.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
const SECONDS = Number(args.seconds ?? 15);
const sim = new Simulator({ tradesPerSecond: Number(args.trades ?? 100) });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await sim.attach(page);
const ws = busyWorkspace();
await page.addInitScript((state) => localStorage.setItem('market-workstation:workspaces', JSON.stringify({ state, version: 1 })), { workspaces: [ws], activeWorkspaceId: ws.id });
const app = args.url ? null : await startApp({ mode: 'preview' });
await page.goto(args.url ?? app.url);
await page.waitForTimeout(6000);
const cdp = await page.context().newCDPSession(page);
if (Number(args.cpu ?? 1) > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(args.cpu) });
// Browser trace for native work (style, layout, paint) alongside the JS profile.
const traceEvents = [];
cdp.on('Tracing.dataCollected', ({ value }) => traceEvents.push(...value));
const traceDone = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' });
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
await page.waitForTimeout(SECONDS * 1000);
const { profile } = await cdp.send('Profiler.stop');
await cdp.send('Tracing.end');
await traceDone;
// Main-thread time by trace event (complete events with durations, on the renderer main thread).
const main = traceEvents.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
const byName = new Map();
for (const e of traceEvents) {
  if (e.ph !== 'X' || !e.dur || (main && (e.pid !== main.pid || e.tid !== main.tid))) continue;
  if (!['Layout', 'UpdateLayoutTree', 'Paint', 'PrePaint', 'Layerize', 'Commit', 'RunTask', 'FunctionCall', 'EventDispatch', 'HitTest', 'ParseHTML', 'TimerFire', 'FireAnimationFrame', 'v8.run', 'MajorGC', 'MinorGC', 'V8.GC_SCAVENGER', 'ScheduleStyleRecalculation', 'UpdateLayerTree', 'IntersectionObserverController::computeIntersections'].includes(e.name)) continue;
  byName.set(e.name, (byName.get(e.name) ?? 0) + e.dur / 1000);
}
console.log('Main-thread trace totals (ms over the window; nested events overlap):');
for (const [k, v] of [...byName].sort((a, b) => b[1] - a[1])) console.log(`${v.toFixed(0).padStart(7)} ms  ${k}`);
if (args.out) writeFileSync(args.out, JSON.stringify(profile));

const byId = new Map(profile.nodes.map((n) => [n.id, n]));
const self = new Map();
const dt = profile.timeDeltas;
profile.samples.forEach((id, i) => {
  const n = byId.get(id);
  const f = n.callFrame;
  const key = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
  self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
});
// Attribute JS self time to the app bundle vs. everything else (browser natives, Playwright's
// in-page WebSocket emulation used by the simulator).
const bySource = { app: 0, other: 0 };
profile.samples.forEach((id, i) => {
  const f = byId.get(id).callFrame;
  if (['(idle)', '(program)', '(garbage collector)', '(root)'].includes(f.functionName)) return;
  bySource[/\/assets\/index-.*\.js$/.test(f.url) ? 'app' : 'other'] += (dt[i] ?? 0) / 1000;
});
console.log(`JS self time: app bundle ${bySource.app.toFixed(0)} ms, other ${bySource.other.toFixed(0)} ms (natives incl. JSON.parse/DOM calls, Playwright WebSocket emulation)`);
const total = [...self.values()].reduce((a, b) => a + b, 0);
const idle = [...self.entries()].filter(([k]) => k.startsWith('(idle)') || k.startsWith('(program)') || k.startsWith('(garbage')).reduce((a, [, v]) => a + v, 0);
console.log(`total ${total.toFixed(0)} ms over ${SECONDS}s; busy (excl. idle/program/gc) ${(total - idle).toFixed(0)} ms`);
for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, Number(args.top ?? 30))) {
  console.log(`${v.toFixed(0).padStart(7)} ms  ${(100 * v / total).toFixed(1).padStart(5)}%  ${k}`);
}
sim.stop();
await browser.close();
await app?.close();
process.exit(0);

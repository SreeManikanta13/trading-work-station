/** Workspaces used by the load test and the profiler (see PERF.md). */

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

export function busyWorkspace() {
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

export function stressWorkspace() {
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

export const altWorkspace = workspace('perf-alt', 'Perf alt', [['a0', 'Alt', 'ADAUSDT']], [
  { id: 'altchart', type: 'chart', clusterId: 'a0', x: 0, y: 0, w: 12, h: 20 },
  { id: 'altbook', type: 'orderBook', clusterId: 'a0', x: 12, y: 0, w: 6, h: 20 },
]);


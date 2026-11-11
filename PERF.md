# Performance and reliability

This document records how the workstation was measured under load, what was changed, and what was
actually observed, including where it is **not** smooth. All numbers come from the runs described
below. They depend on the machine and are best read as a comparison between "before" and "after"
on the same setup, not as absolute guarantees.

## Test setup

| | |
| --- | --- |
| Machine | Cloud container, Intel Xeon @ 2.10 GHz, 4 vCPU, 16 GB RAM |
| Browser | Headless Chromium 153 (Playwright 1.63), viewport 1920×1080 |
| Build | Production build (`npm run build`) served by `vite preview` |
| Market data | Simulated Binance server (`perf/simulator.mjs`), see below. Simulated on purpose: it lets the load be controlled and every displayed order book be checked exactly. Real-data correctness is checked separately by `npm run live-check` (see README). |
| CPU throttling | Runs at 1× (the container's CPU) and 4× (Chrome DevTools CPU throttling, to approximate a slower laptop) |
| "Before" | `main` at the start of this phase, plus only the opt-in diagnostics hook the harness needs |
| "After" | This branch |

### Simulated market (`perf/simulator.mjs`)

The simulator serves the REST endpoints and the combined-stream WebSocket through Playwright
(`page.route` / `page.routeWebSocket`), using Binance's message formats. Symbols, prices and
precision come from real Binance responses recorded in `src/test/fixtures/binance.json`. It
keeps the **authoritative order book** for every symbol, so the app's displayed book can be
compared with it exactly.

Workload per subscribed symbol:

| Stream | Rate |
| --- | --- |
| `@depth@100ms` | 10 events/s, each changing 20 levels per side (≈15% deletions, the rest updates or inserts near the touch) |
| `@aggTrade` | 100 trades/s, in batches every 50 ms. This is a busy-market rate; quiet symbols trade far less. |
| `@ticker` | 1/s |
| `@kline_1m` | every 2 s |

### Scenarios

- **busy:** 10 panels. A watchlist of 10 symbols, plus 3 clusters (BTCUSDT, ETHUSDT, SOLUSDT), each
  with a chart, an order book and a trade tape. ≈ **342 inbound messages/s** (300 trades, 30 depth
  events, 10 tickers, 1.5 klines).
- **stress30:** 30 panels. 3 watchlists, plus 9 clusters (9 different symbols), each with a chart,
  an order book and a trade tape. ≈ **1,000 inbound messages/s**.

## How to run it

```bash
npm run perf -- --scenario=busy --cpu=1 --seconds=30
```
```bash
npm run perf -- --scenario=stress30 --cpu=4 --seconds=30
```
```bash
npm run bench
```

`npm run perf` builds the app and serves it with `vite preview` itself: one command, no second
terminal (pass `--url` to test a server you started). `npm run perf:profile` records a CPU profile
and a browser trace of the busy scenario (main-thread time split into JS, style, layout and paint).
Use it against an unminified build to read function names:

```bash
npx vite build --minify false --outDir dist-profile
```
```bash
npx vite preview --port 4174 --outDir dist-profile
```
```bash
npm run perf:profile -- --seconds=15 --cpu=4 --url=http://localhost:4174/
```

The page is opened with `?diagnostics`, which exposes the stores and per-component render counters
on `window`. Nothing is exposed without that flag.

`npm run perf` **exits with status 1** if any correctness or reliability check fails: an order book
level differing from the simulator, more than one snapshot per book (a gap or resync), page
errors, or any workspace, reconnect or delayed-data check. Performance numbers are informational
and never fail the run. This was verified by injecting a fault into a copy of the simulator: the
run failed and named each affected book.

### What `npm run perf` measures

After all order books are live and a 5 s warm-up, over the measurement window:

- **fps / frame p95 / frames > 50 ms:** from `requestAnimationFrame` intervals.
- **Long tasks:** from `PerformanceObserver('longtask')`, i.e. main-thread tasks over 50 ms.
- **Event-loop lag:** the drift of a 50 ms `setInterval`, a proxy for how late input and messages are handled.
- **Store updates/s:** Zustand market-data store notifications.
- **React renders/s:** per component, from opt-in counters.
- **DOM updates/s per panel:** from `MutationObserver`.
- **Heap:** JS heap after a forced GC, at the start and end of the window (and every 30 s in long runs).
- **Integrity:** the feed is paused, the last batch is allowed to publish, then **every rendered order
  book row (price and quantity) is compared with the simulator's book**. The harness also counts depth
  snapshot requests: exactly one per symbol means no gap was ever detected and no resync happened.
- **Reliability (busy only):**
  - rapid workspace switching (running feeds must match the active workspace);
  - removing panels (their streams must be unsubscribed);
  - reload (the workspace is restored exactly);
  - a dropped connection (books leave Live, resync with one snapshot each, and match again);
  - a 5 s event backlog (live data must turn Stale "delayed" and recover).

## Results

30-second measurement windows. Before → after on the same machine and the same workload.

**Re-verified on `main` after the review fixes** (commit `1272832`, busy scenario, 20 s): 60.0 fps
at 1× and 53.2 fps at 4×, all books exact with one snapshot each, all reliability checks passing.
This is consistent with the tables below.

### busy (10 panels, ≈342 msg/s)

| Metric | 1× before | 1× after | 4× before | 4× after |
| --- | --- | --- | --- | --- |
| fps | 57.6 | **60.0** | 21.2 | **53.3** |
| Frame p95 | 16.8 ms | 16.8 ms | 166.6 ms | **33.3 ms** |
| Frames > 50 ms | 0.2% | **0%** | 26.6% | **1.3%** |
| Long tasks per second (total) | 1.9 ms | **0 ms** | 301 ms | **36 ms** |
| Longest task | 56 ms | none | 166 ms | 101 ms |
| Event-loop lag p95 | 16.5 ms | **0.5 ms** | 154 ms | **54 ms** |
| Heap after GC (start → end) | 9.6 → 10.4 MB | 9.3 → 9.5 MB | 11.1 → 11.6 MB | 9.1 → 10.0 MB |
| Order book integrity | 3/3 exact | 3/3 exact | 3/3 exact | 3/3 exact |
| Depth snapshots per symbol | 1 | 1 | 1 | 1 |

React renders per second, busy at 1× (measured with the render counters):

| Component | Before | After |
| --- | --- | --- |
| Watchlist | 4.6 | **2.0** (once-a-second ticker update + the one-second staleness clock) |
| Order book (each) | 4.6 | 4.7 (one per published update; expected) |
| Trade tape (each) | 4.6 | 4.7 |
| Chart (each) | 0.5 | 0.5 |
| Panel frames (grid) | 0 | 0 |

The order book and trade tape still render once per published update, which is intended. What
changed is how much each render does: only visible rows are rendered, and unchanged rows are
skipped (memoised).

### stress30 (30 panels, ≈1,000 msg/s)

| Metric | 1× before | 1× after | 4× before | 4× after |
| --- | --- | --- | --- | --- |
| fps | 38.3 | **58.2** | 6.8 | **14.3** |
| Frame p95 | 83.3 ms | **16.8 ms** | 533 ms | 200 ms |
| Frames > 50 ms | 8.9% | **0.2%** | 100% | 47.8% |
| Long tasks per second (total) | 213 ms | **6 ms** | 353 ms | 268 ms |
| Event-loop lag p95 | 89.7 ms | **25.4 ms** | 2,942 ms | 218 ms |
| Heap after GC (start → end) | 16.7 → 21.2 MB | 13.9 → 15.2 MB | 26.6 → 32.5 MB | 15.3 → 17.6 MB |
| Order book integrity | 9/9 exact | 9/9 exact | 9/9 exact | 9/9 exact |
| Depth snapshots per symbol | 1 | 1 | 1 | 1 |

**30 panels at 4× CPU is not smooth**: 14 fps, with half the frames over 50 ms. It is much better
than before (the old code fell almost 3 s behind and published only 0.4 store updates/s), but we do
**not** claim 30 panels run smoothly on a slow machine. At 1× on this machine, 30 panels at
≈1,000 msg/s held 58 fps.

### Memory over time (soak)

stress30 at 1× for 150 s. JS heap after GC, sampled every 30 s:
**15.5, 16.0, 15.5, 16.8, 16.4 MB**. Memory levels off. The bounded buffers (trades, candles,
levels, depth event buffer) hold steady instead of growing. The run kept 59.2 fps and all 9 books
stayed exact.

### Reliability checks (busy, 1×)

| Check | Result |
| --- | --- |
| Rapid workspace switching (7 switches, 150 ms apart) | Running feeds match the final workspace exactly, both directions |
| Remove a cluster's order book and trade tape | `@depth` and `@aggTrade` unsubscribed; the cluster's `@kline_1m` kept for its chart |
| Reload after edits | Workspace restored byte-for-byte |
| Drop the connection | Books show *Reconnecting* (no levels), resync in ≈1.7 s with exactly one new snapshot each, then match the simulator exactly |
| 5 s event backlog (back-dated event times) | All badges *Stale*, status bar "delayed …"; all back to *Live* after recovery |

### Order book processing (`npm run bench`, Node 22, same machine)

The work done for each depth event, without rendering:

| Operation | Throughput | Mean |
| --- | --- | --- |
| Apply an event: 1,000 levels/side, 20 changes/side | ≈55,000 events/s | 0.018 ms |
| Apply an event: 5,000 levels/side, 20 changes/side | ≈50,000 events/s | 0.020 ms |
| Apply an event: 1,000 levels/side, 100 changes/side | ≈12,700 events/s | 0.079 ms |
| Publish the top 25 per side: 1,000 levels/side | ≈30,000/s | 0.033 ms |
| Publish the top 25 per side: 5,000 levels/side | ≈6,300/s | 0.159 ms |
| `JSON.parse` + schema validation of a depth message | ≈63,000/s | 0.016 ms |

At the busy workload (30 depth events/s), applying events costs well under 0.1% of one core. Order
book processing is not the bottleneck; rendering was.

## What was found and changed

The first profile (busy, 1×, 15 s) showed the main thread spending ≈2.3 s in **rendering**
(paint 534 ms, layerize 449 ms, layout 407 ms, style 367 ms, commit 303 ms) against ≈0.9 s
running JavaScript. Changes, in order of measured impact:

1. **Render only visible rows.** Trade tapes rendered 60 rows and order books 25 levels per side,
   with only ≈7 rows visible at typical panel sizes. At 100 trades/s per symbol, every update
   inserted and removed dozens of off-screen rows. Panels now measure their height
   (`ResizeObserver`) and render only what fits plus a small buffer. The trade tape renders all
   60 once the user scrolls it. This was the biggest single gain: at 4×, long tasks went from
   ≈258 to ≈35 ms/s.
2. **No CSS transitions on depth bars.** About 50 bars per book animating at several updates a
   second kept the main thread painting continuously.
3. **Memoised rows** in the order book (unchanged levels skip rendering), trade tape (existing trades
   never re-render) and watchlist. **CSS containment** (`contain: strict`) on panel bodies keeps
   layout and paint inside the panel. The trade table uses `table-layout: fixed`.
4. **Publish only changed collections.** Each flush used to copy all four market-data collections,
   so the watchlist re-rendered for every depth or trade update (4.6 renders/s, now 2.0).
5. **Grid panels are memoised** and receive only their own panel and cluster, so layout changes
   (drag/resize) and edits to other clusters don't re-render them. react-grid-layout only reports
   layout changes when a drag ends, so a drag causes one save, not one per mouse move.
6. **Cheaper message path.** The silence watchdog re-armed a timer for every message (hundreds of
   `clearTimeout`/`setTimeout` calls per second); it is now a periodic check. In-order trades are
   queued and merged once per publish instead of rebuilding and sorting the list on every trade.
   The order book picks its top 25 levels with a single-pass selection and keeps each level's price
   as a number, instead of fully sorting the book (and re-parsing prices) on every publish.

The final profile (busy, 4×, 15 s), compared with the profile taken before change 1:
layout 1,519 → **594 ms**, paint 1,122 → **493 ms**, style 458 → **181 ms**, app JS
2,066 → **1,575 ms**.

### What was deliberately not changed

- **Every depth event is processed as it arrives.** Rendering is decoupled: the engine publishes a
  snapshot at most every 250 ms. Invalidation (a gap or disconnect) is published immediately. No
  depth event is skipped or coalesced to save work, and the integrity checks above confirm the
  displayed books are exact.
- The 2,000-event buffer used only while waiting for a snapshot drops its **oldest** events if it
  overflows. That is safe: a snapshot older than the remaining events is detected as stale and
  fetched again. It never happened in these runs (one snapshot per symbol).

## Bounded memory

| Data | Bound |
| --- | --- |
| Trades per symbol | 200 (plus at most 400 queued between publishes) |
| Candles per symbol | 1,000 (stream updates held during a history load: also capped at 1,000) |
| Order book levels | 5,000 per side |
| Buffered depth events while syncing | 2,000 |
| Store data | Removed 3 s after the last panel using a feed closes |
| Stream subscriptions | Reference counted; unsubscribed when unused; the socket closes when nothing is needed |

## Stale and delayed data

- **No updates:** order books and tickers are Stale after 10 s without updates, candles after 15 s,
  trades after 2 min (quiet symbols legitimately pause).
- **Delayed:** if the main thread or network falls behind, messages keep arriving but late, and the
  socket is still open. The engine compares Binance event times with receive times (relative to
  the lowest delay seen in the last 5 minutes, which cancels out clock skew). Above 3 s, live data is
  shown as Stale "delayed" and the status bar shows the delay. Limitation: if data is delayed for
  the entire 5-minute window, the baseline includes the delay and it is not detected.

## Limitations of these measurements

- **Simulated, not live, data.** The load figures use the simulator; `npm run live-check` verifies
  correctness against real Binance streams but does not measure speed. Real traffic differs: depth event sizes vary with
  volatility, and trade rates vary hugely between symbols and over the day.
- **Harness overhead is included.** Playwright's `routeWebSocket` delivers each simulated message
  through injected in-page script. In the 4× profile, roughly half of all JS self time was outside
  the app bundle (browser natives such as `JSON.parse` and DOM calls, *and* this emulation). Real
  WebSocket delivery is native and cheaper, so the app cost is, if anything, overstated.
- **Headless Chromium in a container** has no GPU and no real display. Paint and compositing costs
  on a desktop with a GPU will differ. Frame timings come from `requestAnimationFrame` in a headless
  page.
- **CPU throttling approximates a slow machine.** It slows the main thread only, not the network
  or the compositor.
- **Single runs.** Each figure is one 30 s window, not an average of repeated runs. Expect a few
  percent of run-to-run variation. For example, the "before" stress30 4× run received more messages
  per second (1,320) than the others, because the overloaded page delivered timer-driven batches late.
- **One window.** Each additional browser window (screen) runs its own connection and rendering.
- Not measured: long trading-day runs (hours), real multi-monitor setups, Firefox and Safari.

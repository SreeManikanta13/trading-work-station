# Market Workstation

A browser-based market monitoring workstation. Frontend-only: there is no backend; the browser talks directly to Binance's public market-data endpoints. It is market-data-only: there is no order placement, account access or anything that needs API keys.

> Live **Binance Spot public market data** (no API keys, no trading). See [Market data](#market-data-binance-spot).

## Requirements

- **Node.js 20.19+** (or 22.12+). An `.nvmrc` is included, so `nvm use` picks a suitable version.
- npm 10+ (bundled with Node 20).

## Getting started

```bash
npm install && npm run dev
```

Then open http://localhost:5173. That's the whole application: there is no backend and no second
process; the browser connects to Binance directly. `npm install` uses the committed
`package-lock.json` (use `npm ci` instead for a strictly reproducible install).

## Scripts

| Command              | Description                                   |
| -------------------- | --------------------------------------------- |
| `npm run dev`        | Start the Vite dev server with hot reload     |
| `npm run build`      | Type-check and build for production (`dist/`) |
| `npm run preview`    | Serve the production build locally            |
| `npm run typecheck`  | Run the TypeScript compiler (no emit)         |
| `npm run lint`       | Lint with ESLint (type-aware rules)           |
| `npm test`           | Run the test suite once                       |
| `npm run test:watch` | Run tests in watch mode                       |
| `npm run bench`      | Order book / message-processing micro-benchmarks |
| `npm run perf`       | Browser load test with a simulated market; builds and serves the app itself (see [PERF.md](PERF.md)) |
| `npm run perf:profile` | CPU profile + browser trace of the load-test workload |
| `npm run live-check` | End-to-end check against **real** Binance data (see [Verifying live data](#verifying-live-data)) |

## Tech stack

| Concern            | Library                                     |
| ------------------ | ------------------------------------------- |
| UI                 | React 19 + TypeScript (strict)              |
| Build / dev server | Vite 8                                      |
| Styling            | CSS Modules + CSS custom properties         |
| State              | Zustand                                     |
| REST               | Axios                                       |
| WebSocket          | reconnecting-websocket                      |
| Charts             | TradingView Lightweight Charts              |
| Panel layout       | react-grid-layout                           |
| Icons              | Lucide React                                |
| Validation         | Zod                                         |
| Decimal arithmetic | decimal.js-light                            |
| Testing            | Vitest, jsdom, Testing Library              |
| Linting            | ESLint 10 + typescript-eslint (type-aware)  |

## Concepts

- **Workspace**: a saved arrangement of screens, clusters and panels. Defaults: *Asia Open*, *Quiet Afternoon*, *News Event*.
- **Screen**: one browser window's worth of panels. Open a screen in its own window (⧉ button) and drag it to another monitor; the window URL carries `?screen=N`.
- **Cluster**: a name, a colour, a selected symbol and the panels linked to it. Changing a cluster's symbol updates every panel in it, on every screen and window. Clusters are independent of each other.
- **Panel**: watchlist, order book, trade tape or chart. Each panel belongs to one cluster and one screen.

Workspaces are saved to `localStorage` on every change and restored on load. Other open windows pick up changes through the browser `storage` event, which is what keeps clusters in sync across monitors. Every change is applied on top of the latest saved state, so an edit in one window does not overwrite a just-made edit in another window whose `storage` event hasn't been processed yet. Browsers don't make `localStorage` transactional across windows, so truly simultaneous edits (within the same few microseconds) could still race, but in normal use that can't happen.

## Architecture

```
 Binance Spot (public, production)
   REST  data-api.binance.vision ──┐        WebSocket  stream.binance.com:9443
                                   │                   (fallback data-stream.binance.vision)
                                   ▼                              ▼
             market/binance/restClient.ts          market/binance/streamClient.ts
             (Axios, Zod-validated, host failover,  (reconnecting-websocket, one combined
              429/418 cool-down)                     stream, ref-counted SUBSCRIBE/UNSUBSCRIBE)
                                   └──────────┬───────────────────┘
                                              ▼
              market/feeds/*  one feed per (data type, symbol): ticker, depth (OrderBookSync),
                              trades, klines. Every message is processed as it arrives.
                                              ▼
              market/engine.ts  reference-counts feeds for all panels, publishes changed data
                                to Zustand at most every 250 ms (invalid books immediately)
                                              ▼
              market/store.ts (Zustand) ──▶ panels/* (hooks subscribe + read; status badges)
                                              ▲
              workspace/store.ts (Zustand, localStorage, cross-window sync) ──▶ which panels
              exist, which cluster/symbol each follows, layouts per screen
```

- **The UI doesn't talk to the network.** Panels call hooks such as `useOrderBook(symbol)`, which
  register interest with the engine while the panel is mounted and read the published data from the
  market store. The engine and feeds don't depend on React.
- **Workspace state is separate from market data.** It defines which panels exist and which
  symbol they follow: a cluster's symbol drives every panel in it. That state is validated (Zod),
  persisted to `localStorage`, and synchronised between browser windows (one window per screen).
- **Order books follow Binance's snapshot + diff-depth procedure** in a pure, unit-tested class
  (`market/orderBook.ts`); see [Order book synchronisation](#order-book-synchronisation).

## Project structure

```
src/
  App.tsx                 Shell wiring: toolbar, cluster bar, grid for this window's screen
  components/             Generic UI (AppShell, DropdownMenu, RenameInput, SymbolSelect,
                          ConnectionIndicator, DataStatusBadge, PanelMessage)
  market/
    binance/              Endpoints, Zod schemas, REST client (Axios), stream client (WebSocket)
    feeds/                Ticker, depth, trade and kline feeds
    orderBook.ts          Snapshot + diff-depth synchronisation (pure, no I/O)
    engine.ts             Reference-counted feeds, throttled publishing to the store
    dataStatus.ts         Live / stale / reconnecting / invalid / error rules
    delayTracker.ts       Detects late (backlogged) stream data from event times
    store.ts, hooks.ts    Zustand store read by the UI; hooks that register interest in data
  panels/                 Panel frame, the four panels, status badges, visible-row measuring
  workspace/              Schema, pure model, defaults, store (persistence, cross-window sync),
                          JSON transfer, grid layout helpers, workspace UI components
  styles/global.css       Light theme tokens and base styles
  test/                   Test setup, fakes, end-to-end panel tests, recorded Binance fixtures
perf/                     Load test + simulated Binance server, profiler, live check (Playwright)
PERF.md                   Performance method and measured results
agent-sessions/           Claude Code session exports (see its README)
CLAUDE.md                 Conventions for AI-agent sessions (branch naming, merge workflow)
```

Tests sit next to the code they cover as `*.test.ts(x)`.

## Conventions

- **Styling**: component styles go in a co-located `*.module.css` file. Use the CSS variables from `src/styles/global.css` for colors, spacing and typography rather than hard-coded values.
- **Numbers**: use `decimal.js-light` for price and quantity arithmetic. Don't do money maths with floating-point `number`.
- **External data**: validate API responses and imported files with Zod at the boundary, so the rest of the app works with trusted, typed data.
- **TypeScript**: strict mode with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. `any` is a lint error.

## Market data (Binance Spot)

All data comes from Binance's **production** public market-data API. There is no testnet, no
simulated data and no API key. Reference: the official
[Binance Spot API docs](https://github.com/binance/binance-spot-api-docs)
(`rest-api.md`, `web-socket-streams.md`, `faqs/market_data_only.md`).

### Hosts

| Kind | Primary | Fallback |
| --- | --- | --- |
| REST | `https://data-api.binance.vision` | `https://api.binance.com` |
| WebSocket | `wss://stream.binance.com:9443` | `wss://data-stream.binance.vision:443` |

- **REST** uses `data-api.binance.vision`, the documented host for public market data only. Every
  endpoint below is on its supported list. On a network error, timeout or 5xx the request is
  retried once on `api.binance.com`. 4xx errors are not retried.
- **WebSocket** uses the normal host `stream.binance.com:9443`. After two consecutive failed
  connection attempts the client switches to the documented market-data-only host
  `data-stream.binance.vision`, and alternates between them if failures continue.

Both REST hosts send `Access-Control-Allow-Origin: *`, so the browser can call them directly.
Binance restricts some regions: `api.binance.com` answers HTTP 451 in those regions, which is one
more reason to use `data-api.binance.vision` as the primary REST host.

### What we use

| Endpoint / stream | Weight | Used for |
| --- | --- | --- |
| `GET /api/v3/exchangeInfo?symbols=[…]` | 20 | Tick size and step size per symbol, used to format prices and quantities. Fetched once. |
| `GET /api/v3/ticker/24hr?symbols=[…]` | 2 (≤ 20 symbols) | First watchlist values, batched into one request, before the stream's first tick. |
| `GET /api/v3/depth?symbol=X&limit=1000` | 50 | Order book snapshot for synchronisation. |
| `GET /api/v3/aggTrades?symbol=X&limit=100` | 4 | Fills the trade tape on start and after a reconnect. |
| `GET /api/v3/klines?symbol=X&interval=1m&limit=500` | 2 | Chart history on start and after a reconnect. |
| `<symbol>@ticker` (1000 ms) | – | Watchlist: last price, 24h change %, 24h quote volume. |
| `<symbol>@depth@100ms` | – | Diff-depth events that keep the local order book current. |
| `<symbol>@aggTrade` (real time) | – | Trade tape: price, quantity, aggressor side (`m` = buyer is maker → sell aggressor). |
| `<symbol>@kline_1m` (2000 ms) | – | Live updates of the forming 1-minute candle. |

All streams share **one combined-stream connection** (`/stream?streams=a/b/c`), whose messages
arrive as `{"stream": …, "data": …}`.

### Why these streams

- **Individual `@ticker` streams.** We only receive the symbols on the watchlist (10 streams) instead of
  every symbol on the exchange. The all-market `!miniTicker@arr` pushes every changed symbol each
  second, which is thousands of entries we would discard. The full all-market ticker
  (`!ticker@arr`) no longer appears in the stream documentation. `@ticker` also carries the 24h
  change percent and quote volume directly.
- **Diff-depth (`@depth@100ms`) rather than partial-depth (`@depth20`).** Partial-depth streams send
  only the top 5/10/20 levels and carry no sequence information. Diff-depth with a REST snapshot gives a full
  local book whose consistency we can check: every event's `U`/`u` update ids show whether
  anything was missed. The 100 ms variant keeps the book responsive. Data is published to the UI
  four times a second anyway.
- **`@aggTrade` rather than `@trade`.** One message per taker order at a price, instead of one per
  individual fill. This is what a trade tape should show, with far fewer messages for busy symbols.
- **`@kline_1m`.** It matches the chart's interval and pushes the forming candle every 2 s. A `1s` interval
  would be much noisier for a monitoring chart, and longer intervals hide intraday detail.

### Order book synchronisation

This follows Binance's "How to manage a local order book correctly" procedure
(`src/market/orderBook.ts`, `src/market/feeds/depthFeed.ts`):

1. Subscribe to `<symbol>@depth@100ms` and **buffer** every event.
2. When the first event is buffered, fetch `GET /api/v3/depth?limit=1000`.
3. If the snapshot's `lastUpdateId` is **older than the first buffered event's `U`**, it is stale:
   fetch again after a short delay (250 ms, backing off to 5 s).
4. Drop buffered events with `u <= lastUpdateId`, load the snapshot, then apply the remaining
   buffered events in order. After that, apply live events as they arrive.
5. For each event:
   - `u <= local update id` → ignore (old or duplicate).
   - `U > local update id + 1` → **gap**: discard the book, keep buffering from this event and go
     back to step 2.
   - Otherwise set each price level to its new quantity, delete it when the quantity is `0`, and set the local
     update id to `u`.

**A book is only shown while it is synchronised.** During buffering, resynchronisation or a
failed snapshot, the panel shows "Synchronising order book…" (or the error and retry time), never
the old levels. If the connection drops, every book is discarded immediately, because events may
have been missed. Snapshot responses from an abandoned attempt are ignored. The buffer is capped
at 2000 events (oldest dropped; a too-old snapshot is then detected as stale), and each side is
capped at 5000 levels.

### Subscriptions

- Panels register interest through hooks (`useOrderBook(symbol)` and so on). The engine keeps **one
  feed per data type and symbol**, reference counted, so two panels on the same symbol share one
  stream and one snapshot.
- The watchlist subscribes to the tickers of its symbols. A cluster's symbol only drives streams for
  the panel types it actually has on the screen this window shows. A window that shows no order
  book subscribes to no depth stream.
- When a cluster changes symbol, its panels release the old symbol and watch the new one. A feed is
  stopped (and its data removed from the store) 3 s after its last watcher leaves, so quickly switching back
  doesn't resubscribe.
- The stream client reconciles the wanted streams with what the server has. Changes made in the same
  tick go out as one `UNSUBSCRIBE` and one `SUBSCRIBE`, at most one control message every 250 ms.
  The connection is closed when nothing is needed.
- Each browser window (screen) has its own connection and subscribes only to what it displays.

### Reconnects

- `reconnecting-websocket` reconnects with exponential backoff: 1 s, 2 s, 4 s … up to 30 s, plus up
  to 1 s of random jitter. The backoff resets once a connection has stayed up for 5 s.
- The reconnect URL always contains the **current** set of streams, so subscriptions changed while
  offline are applied and nothing needs resubscribing by message.
- The client also reconnects on a `serverShutdown` event, and if no message has arrived for 60 s.
- On disconnect, order books are discarded and resynchronised from new events and a new snapshot.
  The trade tape and chart are marked stale (the tape is dimmed) and refilled from REST after reconnecting.
- REST failures retry with exponential backoff and jitter (1 s → 30 s). HTTP 429/418 pause **all** REST
  calls for the `Retry-After` period, because Binance's limits are per IP.
- Malformed messages and payloads that fail schema validation are dropped and counted. A failing
  handler never affects others.

### Binance limits that shape the implementation

| Limit | Effect here |
| --- | --- |
| 5 incoming messages/s per connection (pings, pongs and control messages) | Control messages are batched and spaced ≥ 250 ms apart. Subscriptions ride in the connect URL. |
| 1024 streams per connection | Typical use is 10 tickers + up to 3 streams per cluster symbol. |
| 300 connections per 5 minutes per IP | Backoff with jitter, and one connection per window. |
| A connection lasts at most 24 h; server pings every 20 s and expects a pong within 1 min | Handled by reconnecting. Browsers answer pings automatically. |
| REST: 6000 request weight per minute per IP | A cluster symbol costs ~56 weight to start (depth 50 + trades 4 + klines 2). Snapshots are only re-fetched on gaps or reconnects. |
| HTTP 429 / 418 with `Retry-After` | Global REST cool-down; repeated violations escalate to IP bans. |

### Connection and data status

The status bar shows the **connection**: *Connected* (with host and stream count), *Connecting*
(with the attempt number when retrying), *Can't reach … — retrying* (after 3 failed first-connection
attempts), *Reconnecting (attempt n)* or *Idle*. "Connected" only means the socket is open. It says nothing
about whether a panel's data is valid.

Each panel header has a **data status** badge. In narrow panels it shrinks to a coloured dot, and
the tooltip always explains the state:

| Badge | Meaning |
| --- | --- |
| **Live** (green) | Data is synchronised and updates are arriving. |
| **Loading** (grey) | Waiting for first data or for the connection. |
| **Syncing** (amber) | Order book only: waiting for snapshot synchronisation. No levels are shown. |
| **Reconnecting** (amber) | The stream dropped. Order books are cleared; the tape and watchlist are dimmed because their data is from before the drop. |
| **Stale** (amber) | Connected, but no updates for longer than expected: 10 s for tickers and order books, 15 s for candles, 2 min for trades. The data is dimmed. |
| **Invalid** (red) | Order book lost sequence (gap): discarded and resynchronising. |
| **Error** (red) | A request failed, or the stream could not be reached after 3 attempts; the detail says it is retrying. |

An order book is **only Live after a successful snapshot synchronisation**. A connected
WebSocket is not enough. Invalidation (a gap or a disconnect) is published to the UI immediately,
bypassing the 250 ms throttle, so an out-of-sync book never stays on screen. Watchlist rows that
are not updating are dimmed individually. Trades and candles loaded from REST before the stream is
live (or while reconnecting or stale) are dimmed too. No panel shows placeholder zeros: missing values show
"—" or a loading message.

### How this is tested

- Unit tests cover the order book synchroniser, every feed, the stream and REST clients, the
  engine and the status rules (`src/market/**/*.test.ts`).
- `src/test/liveData.test.tsx` renders the whole app against the real engine, feeds and clients.
  REST is served from **real Binance responses recorded in `src/test/fixtures/binance.json`**,
  and WebSocket traffic is Binance-format events through a fake socket. It covers live tickers,
  Syncing → Live, zero-quantity removal, gap → Invalid → resync, latest-first trades, shared
  subscriptions between clusters, symbol switches, and Reconnecting → resync.
- `src/panels/ChartPanel.test.tsx` checks the chart loads history once and then only updates the
  current candle.

### Known limitations

- The order book is built from a 1000-level snapshot. Levels outside it are unknown until they change
  (Binance notes this). The panel shows the best 25 levels per side.
- The UI is updated at most every 250 ms. Tickers refresh every 1 s, and the forming candle every 2 s.
- 24h figures are a rolling 24-hour window, not the UTC day. Times are shown in UTC.
- After a long disconnect, only the last 100 aggregate trades are backfilled, so the tape can have a gap.
- The watchlist is a fixed list of 10 USDT pairs. The fallback precision is replaced by exchangeInfo values once loaded.
- Binance restricts access from some jurisdictions; where the hosts are blocked, no data is shown
  (the status bar then says it can't reach the stream, and panels show Error).
- Only one chart interval (1 minute). No drawing tools or indicators.
- Multi-window: each window has its own connection; truly simultaneous edits in two windows could
  still race (see Concepts).

## Performance

How the UI stays responsive under load, and what was measured, is in [PERF.md](PERF.md). In short:

- Every stream message is processed as it arrives (no depth event is dropped or skipped). The UI is
  updated from a published snapshot at most every 250 ms, and only the collections that changed are replaced.
- Panels render only the rows that fit, rows are memoised, panel bodies use CSS containment, and
  panels are not re-rendered by layout changes or by edits to other clusters.
- Trades (200 per symbol), candles (1000), order book levels (5000 per side) and buffered depth
  events (2000) are bounded. Feeds stop, and their data is removed, 3 s after the last panel using
  them closes.
- Data that arrives late (a processing or network backlog) is detected from Binance event times
  and shown as Stale ("delayed").

## Verifying live data

```bash
npm run live-check
```

This starts the dev server, opens the default workspace in headless Chromium and connects to the
**real** Binance Spot streams. It passes only if every order book reaches *Live* through snapshot
synchronisation and stays Live, each book's update id keeps advancing, best bid < best ask, the
top of book matches Binance's REST `bookTicker` fetched at the same moment (within 0.5%), and the
watchlist, trade tape and charts are Live. It needs Playwright's Chromium
(`npx playwright install chromium`).

Last run (2026-11-11, 20 s window): both books (BTCUSDT, BNBUSDT) Live and matching `bookTicker`
exactly (0% deviation), BTCUSDT applied 11,643 update ids with **one snapshot per book** (no gaps),
≈34 stream messages/s. On that network `stream.binance.com:9443` was not reachable, so the client
fell back to `data-stream.binance.vision` as designed (≈14 s to Live, including the failed attempts).

## Project status

All requested functionality is implemented, tested and verified against live Binance data.
Things that are incomplete or limited, rather than hidden:

- **30+ panels on slow machines** are not smooth (14 fps at 4× CPU throttling; see PERF.md). The
  tested busy setup (10 symbols, 3 clusters with book, tape and chart) stays responsive.
- **Performance figures come from a simulated market** (to control load and check integrity
  exactly); live behaviour is covered by `npm run live-check`, which checks correctness, not speed.
- **Not tested:** Firefox and Safari, real multi-monitor hardware, sessions lasting hours.
- **Watchlist symbols are fixed** (10 USDT pairs); clusters can use any of them.
- `npm audit` reports moderate advisories in **dev-only** lint tooling (ESLint's `minimatch`);
  production dependencies have none.

## Manual testing


Run `npm install && npm run dev` and open http://localhost:5173. The status bar shows the connection (*Connected · stream.binance.com · N streams*).

| What | How |
| --- | --- |
| Cluster symbol | In the cluster bar, change *Majors* to another symbol. All four Majors panels switch; *Exchange* and *Alts* don't. The symbol dropdown in any panel header and a click on a watchlist row do the same for that panel's cluster. |
| Create / rename cluster | **+ New cluster**, type a name, Enter. Rename later with the pencil icon or by double-clicking the name. |
| Add panel to cluster | The **+** on a cluster chip adds a panel of the chosen type to the screen in this window. |
| Reassign / move / remove panel | Panel **⋮** menu: pick another cluster, move to another screen, or remove. |
| Move / resize | Drag a panel by its title; resize from the bottom-right corner. Narrow the window to see the 12-column and single-column layouts. |
| Screen rename | Double-click a screen tab, or focus it and press **F2**. |
| Workspaces | Switch with the workspace dropdown. **⋮** next to it: new, rename (or double-click the dropdown), duplicate, delete, restore defaults. |
| Persistence | Change anything, reload the page: it is restored. |
| Multiple monitors | Switch to *News Event*, click ⧉ and open *Secondary* in a new window. Change the *Correlated* cluster's symbol in either window and watch both update. Switching workspace in one window switches all windows. |
| Export / import | **⋮ → Export as JSON** downloads the workspace. **⋮ → Import from JSON…** loads it as a new workspace (fresh ids, so importing twice is fine). Files are validated before use (size, JSON, schema, unique ids, cluster/screen references, symbol format) and layouts are repaired; invalid files show an error and change nothing. |
| Live data | The watchlist, charts and trade tape fill with Binance data within a few seconds. Order books show *Syncing* briefly, then live levels with a green *Live* badge. `npm run live-check` automates this. |
| Subscriptions | Open DevTools → Network → WS → the stream connection → Messages. Change a cluster's symbol: one `UNSUBSCRIBE` and one `SUBSCRIBE` frame appear. Two panels on the same symbol produce one subscription. |
| Reconnect | Disconnect the machine's network (e.g. turn Wi‑Fi off) for 10–20 s, then reconnect. The status bar shows *Reconnecting* (immediately, or within 60 s via the silence watchdog), order books show *Synchronising…*, then everything recovers. DevTools' *Offline* mode does not reliably close an open WebSocket, so it is not a good test. |

To start over, use **⋮ → Restore default workspaces**, or clear the site's localStorage.

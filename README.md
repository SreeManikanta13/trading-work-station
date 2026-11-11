# Market Workstation

A browser-based market monitoring workstation. Frontend-only: there is no backend, and the app talks directly to public market data APIs from the browser.

> Status: workstation UI with **mock market data**. No exchange connection yet.

## Requirements

- **Node.js 20.19+** (or 22.12+). An `.nvmrc` is included, so `nvm use` picks a suitable version.
- npm 10+ (bundled with Node 20).

## Getting started

```bash
npm ci          # install exact versions from package-lock.json
npm run dev     # start the dev server at http://localhost:5173
```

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

Workspaces are saved to `localStorage` on every change and restored on load. Other open windows pick up changes through the browser `storage` event, which is what keeps clusters in sync across monitors.

## Project structure

```
src/
  App.tsx                 Shell wiring: toolbar, cluster bar, grid for this window's screen
  components/             Generic UI (AppShell, DropdownMenu, RenameInput, SymbolSelect)
  market/                 Mock market data (deterministic), symbols, formatting, shared clock
  panels/                 Panel frame and the four panel bodies; registry maps type → component
  workspace/
    schema.ts             Zod schemas: the source of truth for workspace types and validation
    model.ts              Pure workspace / cluster / panel operations
    grid.ts               Grid breakpoints, panel sizes, responsive layout derivation
    defaults.ts           Default workspaces
    store.ts              Zustand store, localStorage persistence, cross-window sync
    transfer.ts           JSON export / import
    components/           Workspace menu, screen tabs, cluster bar, panel grid
  styles/global.css       Theme tokens (CSS variables) and base styles
  test/setup.ts           Vitest setup
```

Tests sit next to the code they cover as `*.test.ts(x)`.

## Conventions

- **Styling**: component styles go in a co-located `*.module.css` file. Use the CSS variables from `src/styles/global.css` for colors, spacing and typography rather than hard-coded values.
- **Numbers**: use `decimal.js-light` for price and quantity arithmetic. Don't do money maths with floating-point `number`.
- **External data**: validate API responses and imported files with Zod at the boundary, so the rest of the app works with trusted, typed data.
- **TypeScript**: strict mode with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. `any` is a lint error.

## Manual testing

Run `npm run dev` and open http://localhost:5173. Mock prices tick every second.

| What | How |
| --- | --- |
| Cluster symbol | In the cluster bar, change *Majors* to another symbol. All four Majors panels switch; *Exchange* and *Alts* don't. The symbol dropdown in any panel header and a click on a watchlist row do the same for that panel's cluster. |
| Create / rename cluster | **+ New cluster**, type a name, Enter. Rename later with the pencil icon or by double-clicking the name. |
| Add panel to cluster | The **+** on a cluster chip adds a panel of the chosen type to the screen in this window. |
| Reassign / move / remove panel | Panel **⋮** menu: pick another cluster, move to another screen, or remove. |
| Move / resize | Drag a panel by its title; resize from the bottom-right corner. Narrow the window to see the 12-column and single-column layouts. |
| Workspaces | Switch with the workspace dropdown. **⋮** next to it: new, rename (or double-click the dropdown), duplicate, delete, restore defaults. |
| Persistence | Change anything, reload the page: it is restored. |
| Multiple monitors | Switch to *News Event*, click ⧉ and open *Secondary* in a new window. Change the *Correlated* cluster's symbol in either window and watch both update. Switching workspace in one window switches all windows. |
| Export / import | **⋮ → Export as JSON** downloads the workspace. **⋮ → Import from JSON…** loads it as a new workspace (fresh ids, so importing twice is fine). Invalid files show an error. |

To start over, use **⋮ → Restore default workspaces**, or clear the site's localStorage.

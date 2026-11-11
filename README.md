# Market Workstation

A browser-based market monitoring workstation. Frontend-only: there is no backend, and the app talks directly to public market data APIs from the browser.

> Status: project foundation only. Market data features are not implemented yet.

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

## Project structure

```
src/
  main.tsx              Entry point
  App.tsx               Root component
  components/           Shared UI components (each with a co-located .module.css)
  styles/global.css     Theme tokens (CSS variables) and base styles
  test/setup.ts         Vitest setup (jest-dom matchers, cleanup)
```

Tests sit next to the code they cover as `*.test.ts(x)`.

## Conventions

- **Styling**: component styles go in a co-located `*.module.css` file. Use the CSS variables from `src/styles/global.css` for colors, spacing and typography rather than hard-coded values.
- **Numbers**: use `decimal.js-light` for price and quantity arithmetic. Don't do money maths with floating-point `number`.
- **External data**: validate API responses and imported files with Zod at the boundary, so the rest of the app works with trusted, typed data.
- **TypeScript**: strict mode with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. `any` is a lint error.

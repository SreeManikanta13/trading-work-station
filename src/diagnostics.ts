/**
 * Opt-in diagnostics for performance measurement (see PERF.md). Only loaded when the URL contains
 * `?diagnostics`; exposes the stores and engine on `window.__MWS__` for the load-test harness.
 */
import { getMarketData, MarketDataEngine } from './market/engine';
import { useMarketDataStore } from './market/store';
import { useWorkspaceStore } from './workspace/store';

declare global {
  interface Window {
    __MWS__?: {
      marketStore: typeof useMarketDataStore;
      workspaceStore: typeof useWorkspaceStore;
      activeFeeds: () => string[];
    };
  }
}

export function exposeDiagnostics(): void {
  const engine = getMarketData();
  window.__MWS__ = {
    marketStore: useMarketDataStore,
    workspaceStore: useWorkspaceStore,
    activeFeeds: () => (engine instanceof MarketDataEngine ? engine.activeFeedKeys : []),
  };
}

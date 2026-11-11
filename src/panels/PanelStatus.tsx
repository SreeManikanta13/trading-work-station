/**
 * Data-status badges for each panel type, shown in the panel header. They read the same
 * published data as the panel bodies (no extra subscriptions) and re-evaluate staleness each second.
 */
import { DataStatusBadge } from '../components/DataStatusBadge/DataStatusBadge';
import { candleStatus, orderBookStatus, tradeTapeStatus, watchlistStatus } from '../market/dataStatus';
import { useMarketDataStore } from '../market/store';
import { SYMBOL_NAMES } from '../market/symbols';
import { useNow } from '../market/useNow';
import { useConnection, useStreamDelay } from '../market/hooks';
import { countRender } from '../renderCounter';

interface StatusProps {
  symbol: string;
}

export function WatchlistStatus() {
  countRender('Status:Watchlist');
  const tickers = useMarketDataStore((s) => s.tickers);
  return <DataStatusBadge status={watchlistStatus(tickers, SYMBOL_NAMES, useConnection(), useNow(), useStreamDelay())} />;
}

export function OrderBookStatus({ symbol }: StatusProps) {
  countRender(`Status:OrderBook:${symbol}`);
  const view = useMarketDataStore((s) => s.orderBooks[symbol]);
  return <DataStatusBadge status={orderBookStatus(view, useConnection(), useNow(), useStreamDelay())} />;
}

export function TradeTapeStatus({ symbol }: StatusProps) {
  const view = useMarketDataStore((s) => s.tradeTapes[symbol]);
  return <DataStatusBadge status={tradeTapeStatus(view, useConnection(), useNow(), useStreamDelay())} />;
}

export function ChartStatus({ symbol }: StatusProps) {
  const view = useMarketDataStore((s) => s.candles[symbol]);
  return <DataStatusBadge status={candleStatus(view, useConnection(), useNow(), useStreamDelay())} />;
}

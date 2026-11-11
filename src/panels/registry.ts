import type { ComponentType } from 'react';
import { ArrowRightLeft, ChartCandlestick, List, Rows3, type LucideIcon } from 'lucide-react';
import type { PanelType } from '../workspace/schema';
import type { PanelProps } from './types';
import { ChartPanel } from './ChartPanel';
import { OrderBookPanel } from './OrderBookPanel';
import { ChartStatus, OrderBookStatus, TradeTapeStatus, WatchlistStatus } from './PanelStatus';
import { TradeTapePanel } from './TradeTapePanel';
import { WatchlistPanel } from './WatchlistPanel';

interface PanelDefinition {
  component: ComponentType<PanelProps>;
  /** Data-status badge for the panel header. */
  status: ComponentType<{ symbol: string }>;
  icon: LucideIcon;
}

export const PANEL_COMPONENTS: Record<PanelType, PanelDefinition> = {
  watchlist: { component: WatchlistPanel, status: WatchlistStatus, icon: List },
  orderBook: { component: OrderBookPanel, status: OrderBookStatus, icon: Rows3 },
  trades: { component: TradeTapePanel, status: TradeTapeStatus, icon: ArrowRightLeft },
  chart: { component: ChartPanel, status: ChartStatus, icon: ChartCandlestick },
};

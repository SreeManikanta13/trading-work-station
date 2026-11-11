import type { ComponentType } from 'react';
import { ArrowRightLeft, ChartCandlestick, List, Rows3, type LucideIcon } from 'lucide-react';
import type { PanelType } from '../workspace/schema';
import type { PanelProps } from './types';
import { ChartPanel } from './ChartPanel';
import { OrderBookPanel } from './OrderBookPanel';
import { TradeTapePanel } from './TradeTapePanel';
import { WatchlistPanel } from './WatchlistPanel';

export const PANEL_COMPONENTS: Record<PanelType, { component: ComponentType<PanelProps>; icon: LucideIcon }> = {
  watchlist: { component: WatchlistPanel, icon: List },
  orderBook: { component: OrderBookPanel, icon: Rows3 },
  trades: { component: TradeTapePanel, icon: ArrowRightLeft },
  chart: { component: ChartPanel, icon: ChartCandlestick },
};

import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { App } from './App';
import { initialWorkspaceData, useWorkspaceStore } from './workspace/store';
import { setMarketData, type MarketDataSource } from './market/engine';
import { useMarketDataStore } from './market/store';
import type { PanelProps } from './panels/types';

const chartRenders = vi.hoisted(() => new Map<string, number>());

// Lightweight Charts draws on canvas, which jsdom doesn't implement.
vi.mock('./panels/ChartPanel', () => ({
  ChartPanel: ({ symbol }: PanelProps) => {
    chartRenders.set(symbol, (chartRenders.get(symbol) ?? 0) + 1);
    return <div>chart {symbol}</div>;
  },
}));

/** Symbols shown in the headers of all panels belonging to a cluster. */
function panelSymbols(clusterName: string): string[] {
  return screen
    .getAllByRole('region')
    .filter((panel) => panel.getAttribute('aria-label')?.endsWith(`– ${clusterName}`))
    .map((panel) => within(panel).getByRole<HTMLSelectElement>('combobox', { name: /symbol$/ }).value);
}

beforeEach(() => {
  localStorage.clear();
  useWorkspaceStore.setState(initialWorkspaceData());
  window.history.replaceState(null, '', '/');
});

describe('App', () => {
  it('renders the active workspace with its clusters and panels', () => {
    render(<App />);
    expect(screen.getByRole('combobox', { name: 'Workspace' })).toHaveDisplayValue('Asia Open');
    const clusterBar = screen.getByRole('toolbar', { name: 'Clusters' });
    expect(within(clusterBar).getByText('Majors')).toBeInTheDocument();
    expect(panelSymbols('Majors')).toEqual(['BTCUSDT', 'BTCUSDT', 'BTCUSDT', 'BTCUSDT']);
  });

  it('changing a cluster symbol updates all its panels and no other cluster', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Majors symbol' }), 'ETHUSDT');

    expect(panelSymbols('Majors')).toEqual(['ETHUSDT', 'ETHUSDT', 'ETHUSDT', 'ETHUSDT']);
    expect(panelSymbols('Exchange')).toEqual(['BNBUSDT', 'BNBUSDT']);
    expect(panelSymbols('Alts')).toEqual(['SOLUSDT']);
    expect(screen.getByText('chart ETHUSDT')).toBeInTheDocument();
  });

  it('changing the symbol from a panel header updates the whole cluster', async () => {
    const user = userEvent.setup();
    render(<App />);
    const book = screen.getByRole('region', { name: 'Order Book – Exchange' });

    await user.selectOptions(within(book).getByRole('combobox', { name: 'Order Book symbol' }), 'AVAXUSDT');

    expect(panelSymbols('Exchange')).toEqual(['AVAXUSDT', 'AVAXUSDT']);
    expect(panelSymbols('Majors')).toEqual(['BTCUSDT', 'BTCUSDT', 'BTCUSDT', 'BTCUSDT']);
  });

  it('clicking a watchlist row sets the symbol for the watchlist cluster', async () => {
    const user = userEvent.setup();
    render(<App />);
    const watchlist = screen.getByRole('region', { name: 'Watchlist – Majors' });

    await user.click(within(watchlist).getByRole('cell', { name: 'SOLUSDT' }));

    expect(panelSymbols('Majors')).toEqual(['SOLUSDT', 'SOLUSDT', 'SOLUSDT', 'SOLUSDT']);
  });

  it('creates and renames a cluster, then adds a panel to it', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'New cluster' }));
    const nameInput = screen.getByRole('textbox', { name: 'Cluster name' });
    await user.clear(nameInput);
    await user.type(nameInput, 'Momentum{Enter}');

    await user.click(screen.getByRole('button', { name: 'Add panel to Momentum' }));
    await user.click(screen.getByRole('menuitem', { name: 'Trade Tape' }));

    expect(screen.getByRole('region', { name: 'Trade Tape – Momentum' })).toBeInTheDocument();
  });

  it('moves a panel to another cluster from its menu', async () => {
    const user = userEvent.setup();
    render(<App />);
    const chart = screen.getByRole('region', { name: 'Chart – Alts' });

    await user.click(within(chart).getByRole('button', { name: 'Chart options' }));
    await user.click(screen.getByRole('menuitem', { name: 'Majors' }));

    expect(panelSymbols('Majors')).toHaveLength(5);
    expect(panelSymbols('Alts')).toHaveLength(0);
  });

  it('creates, renames and switches workspaces', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Workspace actions' }));
    await user.click(screen.getByRole('menuitem', { name: 'New workspace' }));
    const nameInput = screen.getByRole('textbox', { name: 'Workspace name' });
    await user.clear(nameInput);
    await user.type(nameInput, 'Scalping{Enter}');
    expect(screen.getByRole('combobox', { name: 'Workspace' })).toHaveDisplayValue('Scalping');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Workspace' }), 'News Event');
    expect(screen.getByRole('tab', { name: /Primary/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Secondary/ })).toBeInTheDocument();
  });

  it('shows the screen from the URL so each window can show a different screen', () => {
    useWorkspaceStore.getState().switchWorkspace('news-event');
    window.history.replaceState(null, '', '/?screen=2');
    render(<App />);
    expect(screen.getByRole('tab', { name: /Secondary/ })).toHaveAttribute('aria-selected', 'true');
    expect(panelSymbols('Correlated')).toEqual(['ETHUSDT', 'ETHUSDT', 'ETHUSDT']);
    expect(panelSymbols('Primary')).toEqual([]); // primary panels live on screen 1
  });

  it('reports an error when importing an invalid workspace file', async () => {
    const user = userEvent.setup();
    render(<App />);
    const file = new File(['{"not":"a workspace"}'], 'bad.json', { type: 'application/json' });

    await user.upload(screen.getByTestId('workspace-import-input'), file);

    expect(await screen.findByRole('alert')).toHaveTextContent('Not a valid workspace file');
  });

  it('shows the order book only when it is synchronised', () => {
    const { rerender } = render(<App />);
    const book = screen.getByRole('region', { name: 'Order Book – Majors' });
    expect(within(book).getByText('Synchronising order book…')).toBeInTheDocument();

    useMarketDataStore.setState({
      connection: { status: 'open', host: 'wss://stream.binance.com:9443', streamCount: 5, attempt: 0 },
      orderBooks: {
        BTCUSDT: {
          status: 'live',
          bids: [{ price: '73900.01', quantity: '1.5' }],
          asks: [{ price: '73900.02', quantity: '0.25' }],
          lastUpdateId: 10,
          syncReason: null,
          message: null,
          updatedAt: Date.now(),
        },
      },
    });
    rerender(<App />);
    expect(within(book).getByRole('table', { name: 'BTCUSDT order book' })).toBeInTheDocument();
    expect(within(book).getByText('73,900.01')).toBeInTheDocument();
    expect(within(book).getByText(/Spread 0\.01/)).toBeInTheDocument();
  });

  it('moves market data subscriptions when a cluster changes symbol', async () => {
    const active = new Map<string, number>();
    const track = (key: string) => {
      active.set(key, (active.get(key) ?? 0) + 1);
      return () => {
        active.set(key, (active.get(key) ?? 1) - 1);
        if (active.get(key) === 0) active.delete(key);
      };
    };
    const source: MarketDataSource = {
      watchTickers: (symbols) => track(`tickers:${symbols.length}`),
      watchOrderBook: (symbol) => track(`depth:${symbol}`),
      watchTrades: (symbol) => track(`trades:${symbol}`),
      watchCandles: (symbol) => track(`candles:${symbol}`),
    };
    setMarketData(source);
    const user = userEvent.setup();
    render(<App />);

    const keys = () => [...active.keys()].sort();
    // Asia Open: Majors (BTC) has book+trades, Exchange (BNB) a book, plus the watchlist tickers.
    // (Charts are stubbed in these tests, so candle subscriptions are covered by the engine tests.)
    expect(keys()).toEqual(['depth:BNBUSDT', 'depth:BTCUSDT', 'tickers:10', 'trades:BTCUSDT']);

    await user.selectOptions(screen.getByRole('combobox', { name: 'Majors symbol' }), 'ETHUSDT');
    expect(keys()).toEqual(['depth:BNBUSDT', 'depth:ETHUSDT', 'tickers:10', 'trades:ETHUSDT']);
  });
});

describe('accessibility and menus', () => {
  it('renames a screen from the keyboard with F2', async () => {
    const user = userEvent.setup();
    render(<App />);
    screen.getByRole('tab', { name: /Main/ }).focus();
    await user.keyboard('{F2}');
    const input = screen.getByRole('textbox', { name: 'Screen name' });
    await user.clear(input);
    await user.type(input, 'Left monitor{Enter}');
    expect(screen.getByRole('tab', { name: /Left monitor/ })).toBeInTheDocument();
  });

  it('renders panel menus outside the panel so they cannot be clipped', async () => {
    const user = userEvent.setup();
    render(<App />);
    const chart = screen.getByRole('region', { name: 'Chart – Alts' });
    await user.click(within(chart).getByRole('button', { name: 'Chart options' }));
    const menu = screen.getByRole('menu', { name: 'Chart options' });
    expect(chart).not.toContainElement(menu);
    expect(menu.parentElement).toBe(document.body);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

describe('rendering isolation', () => {
  it('does not re-render panels of other clusters when one cluster changes symbol', async () => {
    const user = userEvent.setup();
    render(<App />);
    const altsBefore = chartRenders.get('SOLUSDT') ?? 0; // Alts cluster chart
    const exchangeBefore = chartRenders.get('BNBUSDT') ?? 0; // Exchange cluster chart

    await user.selectOptions(screen.getByRole('combobox', { name: 'Majors symbol' }), 'ETHUSDT');

    expect(screen.getByText('chart ETHUSDT')).toBeInTheDocument(); // the changed cluster re-rendered
    expect(chartRenders.get('SOLUSDT')).toBe(altsBefore);
    expect(chartRenders.get('BNBUSDT')).toBe(exchangeBefore);
  });

  it('still re-renders a panel menu when another cluster is renamed', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Rename Exchange' }));
    const input = screen.getByRole('textbox', { name: 'Cluster name' });
    await user.clear(input);
    await user.type(input, 'Venue{Enter}');

    const chart = screen.getByRole('region', { name: 'Chart – Alts' });
    await user.click(within(chart).getByRole('button', { name: 'Chart options' }));
    expect(screen.getByRole('menuitem', { name: 'Venue' })).toBeInTheDocument();
  });
});

describe('history-only data', () => {
  it('dims REST-loaded trades until the stream is live', () => {
    useMarketDataStore.setState({
      connection: { status: 'connecting', host: 'wss://stream.binance.com:9443', streamCount: 0, attempt: 1 },
      tradeTapes: {
        BTCUSDT: { status: 'live', updatedAt: Date.now(), trades: [{ id: 1, time: Date.now(), price: '73900.00', quantity: '0.1', side: 'buy' }] },
      },
    });
    const { rerender } = render(<App />);
    const table = within(screen.getByRole('region', { name: 'Trade Tape – Majors' })).getByRole('table');
    expect(table.className).toMatch(/stale/);

    useMarketDataStore.setState({ connection: { status: 'open', host: 'wss://stream.binance.com:9443', streamCount: 5, attempt: 0 } });
    rerender(<App />);
    expect(within(screen.getByRole('region', { name: 'Trade Tape – Majors' })).getByRole('table').className).not.toMatch(/stale/);
  });
});

import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { App } from './App';
import { initialWorkspaceData, useWorkspaceStore } from './workspace/store';
import type { PanelProps } from './panels/types';

// Lightweight Charts draws on canvas, which jsdom doesn't implement.
vi.mock('./panels/ChartPanel', () => ({
  ChartPanel: ({ symbol }: PanelProps) => <div>chart {symbol}</div>,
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
    expect(screen.getByRole('table', { name: 'BTCUSDT order book' })).toBeInTheDocument();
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
});

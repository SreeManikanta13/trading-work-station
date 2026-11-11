import { act, render, screen } from '@testing-library/react';
import { useMarketDataStore } from '../market/store';
import type { Candle, CandleSeries } from '../market/types';
import { ChartPanel } from './ChartPanel';

const series = vi.hoisted(() => {
  const make = () => ({ setData: vi.fn(), update: vi.fn(), applyOptions: vi.fn(), priceScale: () => ({ applyOptions: vi.fn() }) });
  return { candles: make(), volume: make() };
});

vi.mock('lightweight-charts', () => ({
  CandlestickSeries: 'candles',
  HistogramSeries: 'volume',
  ColorType: { Solid: 'solid' },
  createChart: () => ({
    addSeries: (kind: 'candles' | 'volume') => series[kind],
    timeScale: () => ({ scrollToRealTime: vi.fn() }),
    remove: vi.fn(),
  }),
}));

const candle = (minute: number, close: number): Candle => ({ time: minute * 60, open: 1, high: 2, low: 0.5, close, volume: 3 });

function publish(symbol: string, value: Partial<CandleSeries>) {
  act(() => {
    useMarketDataStore.setState({
      candles: { [symbol]: { status: 'live', candles: [], historyVersion: 1, updatedAt: Date.now(), ...value } },
    });
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ChartPanel', () => {
  it('shows a loading state until candles arrive', () => {
    render(<ChartPanel symbol="BTCUSDT" onSymbolSelect={() => undefined} />);
    expect(screen.getByText('Loading candles…')).toBeInTheDocument();
  });

  it('loads history once, then updates only the current candle from the stream', () => {
    render(<ChartPanel symbol="BTCUSDT" onSymbolSelect={() => undefined} />);
    const history = [candle(1, 10), candle(2, 11), candle(3, 12)];
    publish('BTCUSDT', { candles: history });
    expect(series.candles.setData).toHaveBeenCalledTimes(1);
    expect(series.candles.setData.mock.calls[0]?.[0]).toHaveLength(3);
    expect(screen.queryByText('Loading candles…')).not.toBeInTheDocument();

    // Live update of the forming candle (same open time).
    publish('BTCUSDT', { candles: [candle(1, 10), candle(2, 11), candle(3, 12.5)] });
    expect(series.candles.setData).toHaveBeenCalledTimes(1);
    expect(series.candles.update).toHaveBeenLastCalledWith(expect.objectContaining({ time: 180, close: 12.5 }));

    // The candle closes and the next one starts in the same publish: both are drawn.
    series.candles.update.mockClear();
    publish('BTCUSDT', { candles: [candle(1, 10), candle(2, 11), candle(3, 12.7), candle(4, 13)] });
    expect(series.candles.update.mock.calls.map((c) => (c[0] as { time: number }).time)).toEqual([180, 240]);
    expect(series.candles.setData).toHaveBeenCalledTimes(1);
  });

  it('replaces the data when history is reloaded (e.g. after a reconnect)', () => {
    render(<ChartPanel symbol="BTCUSDT" onSymbolSelect={() => undefined} />);
    publish('BTCUSDT', { candles: [candle(1, 10)] });
    publish('BTCUSDT', { candles: [candle(1, 10), candle(2, 11)], historyVersion: 2 });
    expect(series.candles.setData).toHaveBeenCalledTimes(2);
  });

  it('replaces the data when the cluster symbol changes', () => {
    act(() => {
      useMarketDataStore.setState({
        candles: {
          BTCUSDT: { status: 'live', candles: [candle(1, 10)], historyVersion: 1, updatedAt: 0 },
          ETHUSDT: { status: 'live', candles: [candle(1, 2)], historyVersion: 1, updatedAt: 0 },
        },
      });
    });
    const { rerender } = render(<ChartPanel symbol="BTCUSDT" onSymbolSelect={() => undefined} />);
    rerender(<ChartPanel symbol="ETHUSDT" onSymbolSelect={() => undefined} />);
    expect(series.candles.setData).toHaveBeenCalledTimes(2);
    expect(series.candles.setData.mock.calls[1]?.[0]).toEqual([expect.objectContaining({ close: 2 })]);
  });
});

import { useEffect, useRef } from 'react';
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  createChart,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { getCandle, getCandles } from '../market/mockMarket';
import { getSymbolInfo } from '../market/symbols';
import { useMarketTime } from '../market/useMarketTime';
import type { Candle } from '../market/types';
import type { PanelProps } from './types';
import styles from './ChartPanel.module.css';

const INTERVAL_SEC = 60;
const HISTORY = 300;
const UP = '#0f8a5f';
const DOWN = '#c8333b';

interface ChartHandles {
  chart: IChartApi;
  candles: ISeriesApi<'Candlestick'>;
  volume: ISeriesApi<'Histogram'>;
}

function toCandleData(c: Candle): CandlestickData<UTCTimestamp> {
  return { time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close };
}

function toVolumeData(c: Candle): HistogramData<UTCTimestamp> {
  return { time: c.time as UTCTimestamp, value: c.volume, color: c.close >= c.open ? `${UP}55` : `${DOWN}55` };
}

export function ChartPanel({ symbol }: PanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const handlesRef = useRef<ChartHandles | null>(null);
  const now = useMarketTime();

  // Create the chart once; autoSize follows the panel as it is resized.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: '#ffffff' },
        textColor: '#5b6577',
        fontSize: 11,
      },
      grid: { vertLines: { color: '#f0f2f5' }, horzLines: { color: '#f0f2f5' } },
      rightPriceScale: { borderColor: '#dfe3ea' },
      timeScale: { borderColor: '#dfe3ea', timeVisible: true, secondsVisible: false },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      borderVisible: false,
      wickUpColor: UP,
      wickDownColor: DOWN,
    });
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: '', priceFormat: { type: 'volume' } });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    handlesRef.current = { chart, candles, volume };
    return () => {
      handlesRef.current = null;
      chart.remove();
    };
  }, []);

  // Load full history when the symbol changes.
  useEffect(() => {
    const handles = handlesRef.current;
    if (!handles) return;
    const { priceDecimals } = getSymbolInfo(symbol);
    handles.candles.applyOptions({
      priceFormat: { type: 'price', precision: priceDecimals, minMove: 1 / 10 ** priceDecimals },
    });
    const history = getCandles(symbol, Date.now(), HISTORY, INTERVAL_SEC);
    handles.candles.setData(history.map(toCandleData));
    handles.volume.setData(history.map(toVolumeData));
    handles.chart.timeScale().scrollToRealTime();
  }, [symbol]);

  // Update the forming candle on every tick.
  useEffect(() => {
    const handles = handlesRef.current;
    if (!handles) return;
    const openSec = Math.floor(now / 1000 / INTERVAL_SEC) * INTERVAL_SEC;
    const candle = getCandle(symbol, openSec, INTERVAL_SEC, now);
    handles.candles.update(toCandleData(candle));
    handles.volume.update(toVolumeData(candle));
  }, [symbol, now]);

  return <div ref={containerRef} className={styles.chart} aria-label={`${symbol} 1m candlestick chart`} role="img" />;
}

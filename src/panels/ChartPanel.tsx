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
import { PanelMessage } from '../components/PanelMessage/PanelMessage';
import { candleStatus } from '../market/dataStatus';
import { useCandles, useConnection, usePrecision, useStreamDelay } from '../market/hooks';
import { useNow } from '../market/useNow';
import type { Candle } from '../market/types';
import { countRender } from '../renderCounter';
import type { PanelProps } from './types';
import styles from './ChartPanel.module.css';

const UP = '#0f8a5f';
const DOWN = '#c8333b';

interface ChartHandles {
  chart: IChartApi;
  candles: ISeriesApi<'Candlestick'>;
  volume: ISeriesApi<'Histogram'>;
}

/** What has been drawn, so the next update knows whether to replace or extend the series. */
interface Rendered {
  symbol: string;
  historyVersion: number;
  lastTime: number;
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
  const renderedRef = useRef<Rendered | null>(null);
  countRender(`Chart:${symbol}`);
  const series = useCandles(symbol);
  const { priceDecimals } = usePrecision(symbol);
  const hasData = (series?.candles.length ?? 0) > 0;
  // Candles that aren't live (history only, reconnecting, stale) are dimmed, like the trade tape.
  const connection = useConnection();
  const now = useNow();
  const delayMs = useStreamDelay();
  const dimmed = hasData && candleStatus(series, connection, now, delayMs).state !== 'live';

  // Create the chart once; autoSize follows the panel as it is resized.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const chart = createChart(container, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: '#ffffff' }, textColor: '#5b6577', fontSize: 11 },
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
      renderedRef.current = null;
      chart.remove();
    };
  }, []);

  useEffect(() => {
    handlesRef.current?.candles.applyOptions({
      priceFormat: { type: 'price', precision: priceDecimals, minMove: 1 / 10 ** priceDecimals },
    });
  }, [priceDecimals]);

  // Full setData when the symbol or history changes; otherwise only update the newest candles.
  useEffect(() => {
    const handles = handlesRef.current;
    if (!handles || !series || series.candles.length === 0) return;
    const rendered = renderedRef.current;
    const last = series.candles[series.candles.length - 1];
    if (!last) return;

    if (rendered?.symbol !== symbol || rendered.historyVersion !== series.historyVersion) {
      handles.candles.setData(series.candles.map(toCandleData));
      handles.volume.setData(series.candles.map(toVolumeData));
      if (rendered?.symbol !== symbol) handles.chart.timeScale().scrollToRealTime();
    } else {
      // Updates are published in batches, so a closing candle and the next one can arrive together.
      for (const candle of series.candles.filter((c) => c.time >= rendered.lastTime)) {
        handles.candles.update(toCandleData(candle));
        handles.volume.update(toVolumeData(candle));
      }
    }
    renderedRef.current = { symbol, historyVersion: series.historyVersion, lastTime: last.time };
  }, [series, symbol]);

  return (
    <div className={`${styles.wrapper} ${dimmed ? styles.dimmed : ''}`} data-dimmed={dimmed}>
      <div ref={containerRef} className={styles.chart} aria-label={`${symbol} 1m candlestick chart`} role="img" />
      {!hasData && (
        <div className={styles.overlay}>
          {series?.status === 'error' ? (
            <PanelMessage tone="error" title="Chart data unavailable" detail="Retrying…" />
          ) : (
            <PanelMessage title="Loading candles…" />
          )}
        </div>
      )}
    </div>
  );
}

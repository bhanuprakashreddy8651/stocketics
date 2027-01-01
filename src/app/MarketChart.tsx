import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CandlestickSeries, ColorType, createChart, CrosshairMode, HistogramSeries, LineStyle, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts';
import { useTheme } from './theme';
import type { Candle } from './market';

export interface Level { price: number; label: string; tone: 'entry' | 'target' | 'stop' }
const IST = 19800; const UP = '#10b981', DOWN = '#ef4444'; const TONE = { entry: '#0073b7', target: UP, stop: DOWN };
const figure = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Candles with volume below, and the levels of a research call when one is chosen. */
export default function MarketChart({ candles, levels, name, clock, height, tool }: { candles: Candle[]; levels: Level[]; name: string; clock: boolean; height: number; tool?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null); const made = useRef<{ chart: IChartApi; bars: ISeriesApi<'Candlestick'>; volume: ISeriesApi<'Histogram'> } | null>(null); const dark = useTheme() === 'dark'; const [at, setAt] = useState<number | null>(null); const shape = useRef('');
  useEffect(() => {
    const ink = dark ? '#94a3b8' : '#475569', line = dark ? '#1c2b42' : '#e2e8f0', grid = dark ? 'rgb(255 255 255 / .05)' : 'rgb(0 0 0 / .05)';
    const chart = createChart(box.current!, { autoSize: true, layout: { background: { type: ColorType.Solid, color: dark ? '#0e1726' : '#ffffff' }, textColor: ink, fontSize: 11, fontFamily: "'Plus Jakarta Sans', sans-serif" }, grid: { vertLines: { color: grid }, horzLines: { color: grid } }, crosshair: { mode: CrosshairMode.Normal }, rightPriceScale: { borderColor: line, scaleMargins: { top: .1, bottom: .22 } }, timeScale: { borderColor: line, timeVisible: clock, secondsVisible: false }, handleScroll: { vertTouchDrag: false } });
    const bars = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN }); const volume = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: '', lastValueVisible: false, priceLineVisible: false }); volume.priceScale().applyOptions({ scaleMargins: { top: .82, bottom: 0 } });
    chart.subscribeCrosshairMove(e => setAt(typeof e.time === 'number' ? e.time : null)); made.current = { chart, bars, volume }; shape.current = '';
    return () => { made.current = null; chart.remove(); };
  }, [dark, clock]);
  useEffect(() => {
    const m = made.current; if (!m) return; const stamp = (t: number) => t + IST as UTCTimestamp;
    m.bars.setData(candles.map(([t, open, high, low, close]) => ({ time: stamp(t), open, high, low, close }))); m.volume.setData(candles.map(([t, open, , , close, value]) => ({ time: stamp(t), value, color: close >= open ? 'rgb(16 185 129 / .4)' : 'rgb(239 68 68 / .4)' })));
    // Zooming is kept when only the latest candle changed.
    const now = `${name}:${candles[0]?.[0]}`; if (shape.current !== now) { m.chart.timeScale().setVisibleLogicalRange({ from: Math.max(-1, candles.length - 70), to: candles.length + 2 }); shape.current = now; }
  }, [candles, name, dark, clock]);
  useEffect(() => { const m = made.current; if (!m) return; const lines = levels.map(l => m.bars.createPriceLine({ price: l.price, color: TONE[l.tone], lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: l.label })); return () => { if (made.current === m) lines.forEach(l => m.bars.removePriceLine(l)); }; }, [levels, dark, clock]);
  const bar = candles.find(c => c[0] + IST === at) ?? candles[candles.length - 1]; const move = bar ? bar[4] - bar[1] : 0;
  return <><div className="ohlc num" aria-live="off">{bar && <>{(['O', 'H', 'L', 'C'] as const).map((k, i) => <span key={k}>{k} <b className={k === 'C' ? move >= 0 ? 'up' : 'down' : ''}>{figure(bar[i + 1])}</b></span>)}<span className={move >= 0 ? 'up' : 'down'}>{move >= 0 ? '+' : ''}{figure(move)} ({move >= 0 ? '+' : ''}{figure(bar[1] ? move / bar[1] * 100 : 0)}%)</span>{bar[5] > 0 && <span>Vol <b>{bar[5].toLocaleString('en-IN')}</b></span>}</>}{tool}</div><div ref={box} className="candles" role="img" aria-label={`${name} price chart`} style={{ height }} /></>;
}

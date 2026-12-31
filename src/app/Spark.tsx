import { change, type Quote } from './market';

/** The day's prices as a small line. */
export function Spark({ quote, width = 44 }: { quote: Quote; width?: number }) {
  const values = quote.points.map(p => p[1]); if (values.length < 2) return null; const low = Math.min(...values), span = Math.max(...values) - low || 1;
  return <svg className={change(quote) >= 0 ? 'up' : 'down'} width={width} height={16} viewBox={`0 0 ${width} 16`} aria-hidden="true"><polyline fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" points={values.map((v, i) => `${(i / (values.length - 1) * (width - 2) + 1).toFixed(1)},${(14 - (v - low) / span * 12).toFixed(1)}`).join(' ')} /></svg>;
}

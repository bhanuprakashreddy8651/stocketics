import { useMemo, useState } from 'react';
import { BarElement, CategoryScale, Chart, LinearScale, Tooltip } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { count, day, money, periodRange, type Period } from '../core';
import { useTheme } from '../theme';
import { Empty, Failed, Skeleton } from '../ui';
import { byTeam, useReport, type Person } from './report';

Chart.register(BarElement, CategoryScale, LinearScale, Tooltip);
const brief = (d: string) => day(d).replace(/ \d{4}$/, '');
type Measure = 'sales' | 'calls';
const short = (n: number) => n >= 1e7 ? `${n / 1e7}Cr` : n >= 1e5 ? `${n / 1e5}L` : n >= 1000 ? `${n / 1000}k` : String(n);

function RankChart({ title, pick, measure }: { title: string; pick: (p: Person[]) => Person[]; measure: Measure }) {
  const dark = useTheme() === 'dark'; const [period, setPeriod] = useState<Period>('This month'); const range = useMemo(() => periodRange(period), [period]); const report = useReport(range); const value = measure === 'sales' ? money : count;
  const rows = report.data ? pick(report.data.people).filter(p => Number(p[measure]) > 0).sort((a, b) => Number(b[measure]) - Number(a[measure])).slice(0, 8) : [];
  const ink = dark ? '#94a3b8' : '#475569';
  return <section className="card chart-card"><header><select className="input" aria-label={`Period for ${title}`} value={period} onChange={e => setPeriod(e.target.value as Period)}>{(['This month', 'This week', 'Today', 'Previous month'] as Period[]).map(p => <option key={p}>{p}</option>)}</select><h2>{title}</h2><span>{range.from === range.to ? brief(range.from) : `${brief(range.from)} to ${brief(range.to)}`}</span></header>
    {report.error ? <Failed error={report.error} retry={report.reload} /> : !report.data ? <Skeleton lines={5} /> : !rows.length ? <div className="chart-box" style={{ display: 'grid', placeItems: 'center' }}><Empty title={measure === 'sales' ? 'No verified sales yet' : 'No calls yet'}>{measure === 'sales' ? 'Bars appear as Finance verifies payments.' : 'Bars appear as calls are recorded.'}</Empty></div>
      : <div className="chart-box"><Bar aria-label={`${title}: ${rows.map(r => `${r.name} ${value(Number(r[measure]))}`).join(', ')}`} role="img" data={{ labels: rows.map(r => r.name), datasets: [{ data: rows.map(r => Number(r[measure])), backgroundColor: rows.map((_, i) => i === 0 ? (dark ? '#60a5fa' : '#2E5685') : '#3B82F6'), hoverBackgroundColor: '#0088EA', borderRadius: 4, maxBarThickness: 42 }] }}
        options={{ responsive: true, maintainAspectRatio: false, animation: { duration: 600, easing: 'easeOutQuart' }, plugins: { legend: { display: false }, tooltip: { backgroundColor: '#1e293b', padding: 10, displayColors: false, callbacks: { label: c => value(Number(c.raw)) } } }, scales: { x: { grid: { display: false }, ticks: { color: ink, font: { family: 'Plus Jakarta Sans, sans-serif', size: 11, weight: 600 } } }, y: { beginAtZero: true, border: { display: false }, grid: { color: dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.08)' }, ticks: { color: ink, precision: 0, callback: v => measure === 'sales' ? `\u20B9${short(Number(v))}` : short(Number(v)) } } } }} /></div>}</section>;
}
export default function SalesCharts({ oneTeam }: { oneTeam: boolean }) {
  return <div className="grid2"><RankChart title="Sales executive" pick={p => p} measure="sales" />{oneTeam ? <RankChart title="Calls" pick={p => p} measure="calls" /> : <RankChart title="Teams" pick={byTeam} measure="sales" />}</div>;
}

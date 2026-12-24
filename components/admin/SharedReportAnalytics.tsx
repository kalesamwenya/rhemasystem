'use client';

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface ReportMetric {
  label: string;
  value: number;
  format: string;
}

export interface ReportSeries {
  key: string;
  name: string;
  color: string;
  values: number[];
  format?: string;
}

export interface ReportChart {
  title: string;
  type: 'line' | 'bar' | 'pie';
  labels?: string[];
  series?: ReportSeries[];
  data?: Array<{ name: string; value: number }>;
  unit?: string;
}

export interface ReportSnapshot {
  type: string;
  type_label: string;
  start_date: string;
  end_date: string;
  metrics: ReportMetric[];
  charts: ReportChart[];
  insights: string[];
  scope_note: string;
}

export function formatReportValue(value: number, format: string): string {
  if (format.startsWith('currency:')) {
    const currency = format.slice('currency:'.length);
    return new Intl.NumberFormat('en-ZM', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  }
  if (format === 'percent') return `${value.toFixed(1)}%`;
  return new Intl.NumberFormat('en-ZM', { maximumFractionDigits: 2 }).format(value);
}

function formatChartValue(value: number, unit = ''): string {
  if (unit === 'currency') return new Intl.NumberFormat('en-ZM', {
    style: 'currency',
    currency: 'ZMW',
    maximumFractionDigits: 2,
  }).format(value);
  return new Intl.NumberFormat('en-ZM', { maximumFractionDigits: 2 }).format(value);
}

export default function SharedReportAnalytics({ snapshot }: { snapshot: ReportSnapshot }) {
  const colors = ['#0ea5e9', '#f97316', '#10b981', '#8b5cf6', '#ef4444', '#14b8a6'];
  const rowsForChart = (chart: ReportChart) => (chart.labels ?? []).map((label, index) => {
    const row: Record<string, string | number> = { label };
    for (const series of chart.series ?? []) row[series.key] = series.values[index] ?? 0;
    return row;
  });

  return (
    <section className="space-y-5" aria-label="Report data and analysis">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {snapshot.metrics.map((metric) => (
          <article key={metric.label} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs font-semibold text-slate-500">{metric.label}</p>
            <p className="mt-2 text-xl font-black tracking-tight text-slate-950">{formatReportValue(metric.value, metric.format)}</p>
          </article>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        {snapshot.charts.map((chart, chartIndex) => (
          <article key={`${chart.title}-${chartIndex}`} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-bold text-slate-900">{chart.title}</h2>
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chart.type === 'pie' ? (
                  <PieChart>
                    <Pie data={chart.data ?? []} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius="76%" label>
                      {(chart.data ?? []).map((entry, index) => (
                        <Cell key={`${entry.name}-${index}`} fill={colors[index % colors.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value) => formatChartValue(Number(value))} />
                    <Legend />
                  </PieChart>
                ) : chart.data ? (
                  <BarChart data={chart.data} margin={{ top: 12, right: 12, left: 0, bottom: 32 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-24} textAnchor="end" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(value, name) => {
                      const format = chart.series?.find((series) => series.name === String(name))?.format;
                      return format ? formatReportValue(Number(value), format) : formatChartValue(Number(value), chart.unit);
                    }} />
                    <Bar dataKey="value" name="Count" fill="#0ea5e9" radius={[5, 5, 0, 0]} />
                  </BarChart>
                ) : chart.type === 'line' ? (
                  <LineChart data={rowsForChart(chart)} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(value, name) => {
                      const format = chart.series?.find((series) => series.name === String(name))?.format;
                      return format ? formatReportValue(Number(value), format) : formatChartValue(Number(value), chart.unit);
                    }} />
                    <Legend />
                    {chart.series?.map((series) => (
                      <Line key={series.key} type="monotone" dataKey={series.key} name={series.name} stroke={series.color} strokeWidth={2.5} dot={{ r: 3 }} />
                    ))}
                  </LineChart>
                ) : (
                  <BarChart data={rowsForChart(chart)} margin={{ top: 12, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                    <Tooltip formatter={(value) => formatChartValue(Number(value), chart.unit)} />
                    <Legend />
                    {chart.series?.map((series) => (
                      <Bar key={series.key} dataKey={series.key} name={series.name} fill={series.color} radius={[4, 4, 0, 0]} />
                    ))}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </article>
        ))}
      </div>

      <article className="rounded-xl border border-slate-200 bg-emerald-50/50 p-4">
        <h2 className="text-sm font-bold text-slate-900">What the data shows</h2>
        <ul className="mt-2 space-y-2 text-sm leading-6 text-slate-700">
          {snapshot.insights.map((insight, index) => <li key={`${index}-${insight}`}>{insight}</li>)}
        </ul>
        <p className="mt-3 border-t border-emerald-100 pt-3 text-xs leading-5 text-slate-500">{snapshot.scope_note}</p>
      </article>
    </section>
  );
}

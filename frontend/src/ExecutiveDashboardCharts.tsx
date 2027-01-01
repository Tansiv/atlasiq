import { chartPaint } from "./components/ChartPaint";
import { useId } from "react";
import {
  Area, Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from "recharts";
import { formatDashboardNumber } from "./executiveDashboardModel";

type TrendPoint = { label: string; value: number };
type CategoryPoint = { label: string; value: number; cumulative: number };
type ScatterPoint = { label: string; x: number; y: number };
type Props = {
  kind: "trend" | "bridge" | "quadrant" | "pareto";
  data: TrendPoint[] | CategoryPoint[] | ScatterPoint[];
  currency: boolean;
  medianX?: number | null;
  medianY?: number | null;
};

const tooltipStyle = {
  background: "var(--paper)",
  border: "1px solid var(--line)",
  color: "var(--ink)",
  borderRadius: 8,
  fontSize: 11,
};

function Chart({ children }: { children: React.ReactElement }) {
  return <div className="executive-chart">
    <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
  </div>;
}

export default function ExecutiveDashboardCharts({ kind, data, currency, medianX, medianY }: Props) {
  const gradient = useId();
  if (kind === "trend") {
    const points = data as TrendPoint[];
    return <Chart><ComposedChart data={points} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
      <defs><linearGradient id={gradient} x2="0" y2="1"><stop stopColor="var(--chart-primary)" stopOpacity=".38" /><stop offset="1" stopColor="var(--chart-primary)" stopOpacity=".03" /></linearGradient></defs>
      <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
      <XAxis dataKey="label" minTickGap={28} tick={{ fill: "var(--chart-tick)", fontSize: 10 }} />
      <YAxis width={64} tickFormatter={value => formatDashboardNumber(Number(value))} tick={{ fill: "var(--chart-tick)", fontSize: 10 }} />
      <Tooltip contentStyle={tooltipStyle} formatter={value => [formatDashboardNumber(Number(value), currency), "Actual"]} />
      <Area dataKey="value" fill={`url(#${gradient})`} fillOpacity={1} stroke="none" isAnimationActive="auto" animationDuration={360} />
      <Line dataKey="value" name="Actual" stroke="var(--chart-primary)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive="auto" animationDuration={360} />
    </ComposedChart></Chart>;
  }
  if (kind === "bridge") {
    const points = data as CategoryPoint[];
    let running = 0;
    const waterfall = points.map(point => {
      const next = running + point.value;
      const item = { ...point, base: Math.min(running, next), size: Math.abs(point.value) };
      running = next;
      return item;
    });
    return <Chart><ComposedChart data={waterfall} margin={{ top: 8, right: 10, bottom: 8, left: 0 }}>
      <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
      <XAxis dataKey="label" interval={0} angle={-20} textAnchor="end" height={54} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} />
      <YAxis width={64} tickFormatter={value => formatDashboardNumber(Number(value))} tick={{ fill: "var(--chart-tick)", fontSize: 10 }} />
      <Tooltip contentStyle={tooltipStyle} formatter={value => [formatDashboardNumber(Number(value), currency), "Contribution"]} />
      <Bar dataKey="base" stackId="bridge" fill="transparent" isAnimationActive="auto" animationDuration={360} />
      <Bar dataKey="size" stackId="bridge" name="Contribution" isAnimationActive="auto" animationDuration={360}>
        {waterfall.map(point => <Cell key={point.label} fill={point.value >= 0 ? chartPaint("primary") : chartPaint("accent")} fillOpacity={point.value >= 0 ? 0.85 : 0.5} />)}
      </Bar>
    </ComposedChart></Chart>;
  }
  if (kind === "quadrant") {
    const points = data as ScatterPoint[];
    return <Chart><ScatterChart margin={{ top: 10, right: 16, bottom: 8, left: 0 }}>
      <CartesianGrid stroke="var(--chart-grid)" />
      <XAxis type="number" dataKey="x" name="Rows" tickFormatter={value => formatDashboardNumber(Number(value))} tick={{ fill: "var(--chart-tick)", fontSize: 10 }} />
      <YAxis type="number" dataKey="y" name="Mean" tickFormatter={value => formatDashboardNumber(Number(value), currency)} tick={{ fill: "var(--chart-tick)", fontSize: 10 }} />
      <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [formatDashboardNumber(Number(value), name === "Mean" && currency), name]} />
      {medianX !== null && medianX !== undefined && <ReferenceLine x={medianX} stroke="var(--muted)" strokeDasharray="4 4" />}
      {medianY !== null && medianY !== undefined && <ReferenceLine y={medianY} stroke="var(--muted)" strokeDasharray="4 4" />}
      <Scatter data={points} name="Segment" fill={chartPaint("primary")} isAnimationActive="auto" animationDuration={360} />
    </ScatterChart></Chart>;
  }
  const points = data as CategoryPoint[];
  return <Chart><ComposedChart data={points} margin={{ top: 8, right: 14, bottom: 4, left: 0 }}>
    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
    <XAxis dataKey="label" interval={0} angle={-20} textAnchor="end" height={54} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} />
    <YAxis yAxisId="actual" width={60} tickFormatter={value => formatDashboardNumber(Number(value))} tick={{ fill: "var(--chart-tick)", fontSize: 10 }} />
    <YAxis yAxisId="share" orientation="right" domain={[0, 100]} tickFormatter={value => `${value}%`} tick={{ fill: "var(--chart-tick)", fontSize: 10 }} />
    <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [name === "Cumulative share" ? `${formatDashboardNumber(Number(value))}%` : formatDashboardNumber(Number(value), currency), name]} />
    <ReferenceLine yAxisId="share" y={80} stroke="var(--muted)" strokeDasharray="4 4" />
    <Bar yAxisId="actual" dataKey="value" name="Actual" fill={chartPaint("primary")} isAnimationActive="auto" animationDuration={360} />
    <Line yAxisId="share" dataKey="cumulative" name="Cumulative share" stroke="var(--accent-strong)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive="auto" animationDuration={360} />
  </ComposedChart></Chart>;
}

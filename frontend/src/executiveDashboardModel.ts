export type DashboardRole = "admin" | "analyst" | "stakeholder";

export type ExecutiveInsight = {
  dataset_id: string;
  dataset_name: string;
  dataset_row_count: number;
  metric_name: string;
  metric_currency: boolean;
  evidence_id: string;
  charts: {
    category_series: { label: string; value: number }[];
    monthly_series: { label: string; value: number }[];
  };
  quality_score: { overall: number; completeness: number; validity: number; uniqueness: number };
  exploratory?: {
    grouped_summary: { label: string; count: number; mean: number; median: number; iqr: number; standard_deviation: number }[];
    correlation_matrix: { name: string; values: { column: string; value: number | null }[] }[];
  };
};

export type ExecutiveDataset = {
  id: string;
  name: string;
  row_count: number;
  quality_score: { overall: number };
  created_at: string;
};

export type ExecutiveMember = { id: string; role: DashboardRole };
export type ExecutiveAuditEvent = { id: string; ts: string; status: string };
export type ExecutiveCategory = { label: string; value: number; cumulative: number };

export function formatDashboardNumber(value: number | null | undefined, currency = false) {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const formatted = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
  return currency ? `$${formatted}` : formatted;
}

export function buildExecutiveModel(
  insight: ExecutiveInsight,
  filters: { start: string; end: string; query: string; segment: string },
) {
  const monthly = insight.charts.monthly_series.filter(({ label }) =>
    (!filters.start || label >= filters.start) && (!filters.end || label <= filters.end));
  const categories = insight.charts.category_series
    .filter(({ label }) => !filters.query || label.toLocaleLowerCase().includes(filters.query.toLocaleLowerCase()))
    .filter(({ label }) => !filters.segment || label === filters.segment);
  const categoryTotal = categories.reduce((total, point) => total + point.value, 0);
  const paretoEligible = insight.charts.category_series.every(point => point.value >= 0)
    && insight.charts.category_series.length > 0
    && insight.charts.category_series.reduce((total, point) => total + point.value, 0) > 0;
  let cumulativeTotal = 0;
  const pareto: ExecutiveCategory[] = categories.map(point => {
    cumulativeTotal += point.value;
    return {
      label: point.label,
      value: point.value,
      cumulative: categoryTotal ? cumulativeTotal / categoryTotal * 100 : 0,
    };
  });
  const concentrationCount = !filters.segment && paretoEligible
    ? pareto.findIndex(point => point.cumulative >= 80) + 1
    : null;
  const total = monthly.length
    ? monthly.reduce((sum, point) => sum + point.value, 0)
    : null;
  const latest = monthly.at(-1);
  const previous = monthly.at(-2);
  const periodDelta = latest && previous ? latest.value - previous.value : null;
  const periodDeltaPct = periodDelta !== null && previous && previous.value !== 0
    ? periodDelta / Math.abs(previous.value) * 100
    : null;
  const mean = monthly.length ? monthly.reduce((sum, point) => sum + point.value, 0) / monthly.length : 0;
  const deviation = monthly.length
    ? Math.sqrt(monthly.reduce((sum, point) => sum + (point.value - mean) ** 2, 0) / monthly.length)
    : 0;
  const anomalies = monthly.length >= 3 && deviation > 0
    ? monthly.filter(point => Math.abs(point.value - mean) > 3 * deviation)
    : [];
  const grouped = (insight.exploratory?.grouped_summary ?? [])
    .filter(({ label }) => !filters.query || label.toLocaleLowerCase().includes(filters.query.toLocaleLowerCase()))
    .filter(({ label }) => !filters.segment || label === filters.segment);
  const scatter = grouped.map(group => ({ x: group.count, y: group.mean, label: group.label }));
  const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    if (!sorted.length) return null;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  const correlation = (insight.exploratory?.correlation_matrix ?? [])
    .flatMap(row => row.values
      .filter(cell => cell.column !== row.name && cell.value !== null)
      .map(cell => ({ left: row.name, right: cell.column, value: cell.value! })))
    .sort((left, right) => Math.abs(right.value) - Math.abs(left.value))[0] ?? null;

  return {
    monthly,
    categories,
    pareto,
    concentrationCount: concentrationCount && concentrationCount > 0 ? concentrationCount : null,
    total,
    latest,
    previous,
    periodDelta,
    periodDeltaPct,
    anomalies,
    scatter,
    medianX: median(scatter.map(point => point.x)),
    medianY: median(scatter.map(point => point.y)),
    correlation,
  };
}

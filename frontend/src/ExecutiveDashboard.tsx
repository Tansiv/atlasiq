import { AnimatedButton } from "./components/motion/AnimatedButton";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UIEvent } from "react";
import {
  buildExecutiveModel, DashboardRole, ExecutiveAuditEvent, ExecutiveDataset,
  ExecutiveInsight, ExecutiveMember, formatDashboardNumber,
} from "./executiveDashboardModel";
import "./executiveDashboard.css";

const ExecutiveCharts = lazy(() => import("./ExecutiveDashboardCharts"));

type Props = {
  insight: ExecutiveInsight;
  role: DashboardRole;
  isAdmin: boolean;
  datasets: ExecutiveDataset[];
  members: ExecutiveMember[];
  events: ExecutiveAuditEvent[];
};

const rowHeight = 48;
const overscan = 6;

function Skeleton() {
  return <section className="executive-loading" aria-label="Loading executive dashboard" aria-busy="true">
    <span className="executive-skeleton executive-skeleton-banner" />
    <div>{Array.from({ length: 4 }, (_, index) => <span className="executive-skeleton" key={index} />)}</div>
    <div><span className="executive-skeleton executive-skeleton-chart" /><span className="executive-skeleton executive-skeleton-chart" /></div>
    <span className="executive-skeleton executive-skeleton-table" />
  </section>;
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="executive-history-missing">History unavailable</span>;
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  const points = values.map((value, index) =>
    `${(index / (values.length - 1)) * 100},${22 - ((value - min) / range) * 20}`).join(" ");
  return <svg className="executive-sparkline" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
    <polyline points={points} fill="none" stroke="var(--chart-primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
  </svg>;
}

function downloadFile(filename: string, value: string, type: string) {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value: unknown) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function freshnessLabel(datasets: ExecutiveDataset[]) {
  const newest = datasets
    .map(dataset => Date.parse(dataset.created_at))
    .filter(Number.isFinite)
    .reduce((latest, value) => Math.max(latest, value), 0);
  if (!newest) return "No import timestamp";
  const ageDays = Math.floor(Math.max(0, Date.now() - newest) / 86_400_000);
  return ageDays === 0 ? "Updated today" : `${ageDays} day${ageDays === 1 ? "" : "s"} ago`;
}

function Dashboard({ insight, role, isAdmin, datasets, members, events }: Props) {
  const [query, setQuery] = useState("");
  const [settledQuery, setSettledQuery] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [segment, setSegment] = useState("");
  const [moverOrder, setMoverOrder] = useState<"top" | "bottom">("top");
  const [healthThreshold, setHealthThreshold] = useState(90);
  const [scrollTop, setScrollTop] = useState(0);
  const [printing, setPrinting] = useState(false);
  const tableViewport = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setSettledQuery(query.trim()), 240);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const beforePrint = () => setPrinting(true);
    const afterPrint = () => setPrinting(false);
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, []);

  const model = useMemo(
    () => buildExecutiveModel(insight, { start, end, query: settledQuery, segment }),
    [insight, start, end, settledQuery, segment],
  );
  const totalCategoryValue = useMemo(
    () => model.categories.reduce((total, point) => total + point.value, 0),
    [model.categories],
  );
  const topDriver = model.categories.reduce<{ label: string; value: number } | null>(
    (best, point) => !best || point.value > best.value ? point : best,
    null,
  );
  const categoryShare = topDriver && totalCategoryValue > 0
    ? topDriver.value / totalCategoryValue * 100
    : null;
  const correlationText = model.correlation
    ? `${model.correlation.left} and ${model.correlation.right} have the strongest available correlation (r = ${formatDashboardNumber(model.correlation.value)}). Correlation is not evidence of causation.`
    : "A measure correlation is not available in this role summary.";
  const narrative = [
    model.total === null
      ? `${insight.dataset_name} contains ${formatDashboardNumber(insight.dataset_row_count)} analyzed rows; dated metric totals are not available for the selected period.`
      : `${formatDashboardNumber(model.total, insight.metric_currency)} in ${insight.metric_name} across ${model.monthly.length} dated periods and ${formatDashboardNumber(insight.dataset_row_count)} analyzed rows.`,
    model.periodDeltaPct === null
      ? "There is no non-zero previous period for a percentage comparison."
      : `The latest period ${model.periodDelta! >= 0 ? "increased" : "decreased"} ${formatDashboardNumber(Math.abs(model.periodDeltaPct))}% versus the prior period.`,
    topDriver && categoryShare !== null
      ? `${topDriver.label} is the leading category at ${formatDashboardNumber(categoryShare)}% of the displayed category total.`
      : "No category breakdown is available for this selection.",
    model.concentrationCount
      ? `The 80% concentration point is reached by ${model.concentrationCount} of ${model.categories.length} displayed categories.`
      : "80/20 concentration is unavailable for this filtered category set.",
    model.anomalies.length
      ? `${model.anomalies.length} monthly value${model.anomalies.length === 1 ? " exceeds" : "s exceed"} three standard deviations from the selected-period mean.`
      : "No monthly value exceeds three standard deviations in the selected periods.",
    correlationText,
  ].join(" ");

  const rows = useMemo(() => [...model.categories].sort((left, right) =>
    moverOrder === "top" ? right.value - left.value : left.value - right.value), [model.categories, moverOrder]);
  const visibleCount = printing ? rows.length : Math.ceil((tableViewport.current?.clientHeight ?? 360) / rowHeight) + overscan * 2;
  const firstRow = printing ? 0 : Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const visibleRows = rows.slice(firstRow, firstRow + visibleCount);
  const topSpace = firstRow * rowHeight;
  const bottomSpace = Math.max(0, (rows.length - firstRow - visibleRows.length) * rowHeight);
  const onTableScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    setScrollTop(event.currentTarget.scrollTop);
  }, []);
  const exportCsv = useCallback(() => {
    const lines = [
      ["segment", "actual", "target", "variance", "variance_pct", "rag"],
      ...rows.map(point => [point.label, point.value, "", "", "", "Target not configured"]),
    ];
    downloadFile("atlasiq-executive-variance.csv", lines.map(row => row.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
  }, [rows]);
  const exportJson = useCallback(() => {
    downloadFile("atlasiq-executive-summary.json", JSON.stringify({
      generated_at: new Date().toISOString(),
      role,
      evidence_id: insight.evidence_id,
      dataset: { id: insight.dataset_id, name: insight.dataset_name },
      filters: { start, end, query: settledQuery, segment },
      narrative,
      metrics: {
        dated_total: model.total,
        latest_period_delta: model.periodDelta,
        latest_period_delta_pct: model.periodDeltaPct,
        analyzed_rows: insight.dataset_row_count,
        data_health: insight.quality_score,
      },
      categories: rows.map(point => ({ ...point, target: null, variance: null, variance_pct: null })),
    }, null, 2), "application/json");
  }, [role, insight, start, end, settledQuery, segment, narrative, model, rows]);

  const thresholdAlertCount = datasets.filter(dataset => dataset.quality_score.overall < healthThreshold).length;
  const failureCount = events.filter(event => event.status !== "succeeded").length;
  const startOptions = insight.charts.monthly_series.map(point => point.label);
  const latestValues = model.monthly.map(point => point.value);
  const percentChanges = model.monthly.slice(1).flatMap((point, index) => {
    const previous = model.monthly[index].value;
    return previous === 0 ? [] : [(point.value - previous) / Math.abs(previous) * 100];
  });
  const quality = insight.quality_score.overall;

  return <section className="executive-dashboard" aria-labelledby="executive-dashboard-title" data-role={role}>
    <header className="executive-banner">
      <div className="executive-banner-copy">
        <p className="overline">DECISION BRIEFING · {role.toUpperCase()}</p>
        <h2 id="executive-dashboard-title">{insight.dataset_name}</h2>
        <p className="executive-narrative">{narrative}</p>
        <span className="executive-evidence">Evidence {insight.evidence_id} · {formatDashboardNumber(insight.dataset_row_count)} rows</span>
      </div>
      <div className="executive-controls">
        <label>From
          <select aria-label="Executive summary from month" value={start} onChange={event => setStart(event.target.value)}>
            <option value="">All periods</option>
            {startOptions.map(month => <option key={month} value={month}>{month}</option>)}
          </select>
        </label>
        <label>Through
          <select aria-label="Executive summary through month" value={end} onChange={event => setEnd(event.target.value)}>
            <option value="">Latest</option>
            {startOptions.map(month => <option key={month} value={month}>{month}</option>)}
          </select>
        </label>
        <label className="executive-search">Filter segments
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search categories" aria-label="Filter executive dashboard categories" />
        </label>
        <div className="executive-export" aria-label="Export executive summary">
          <AnimatedButton variant="secondary" type="button" onClick={exportCsv}>CSV</AnimatedButton>
          <AnimatedButton variant="secondary" type="button" onClick={exportJson}>JSON</AnimatedButton>
          <AnimatedButton variant="secondary" type="button" onClick={() => window.print()}>PDF / Print</AnimatedButton>
        </div>
      </div>
    </header>

    {isAdmin && <section className="executive-admin" aria-label="Admin data and workspace health">
      <div><span>Latest source import</span><strong>{freshnessLabel(datasets)}</strong></div>
      <div><span>Workspace users</span><strong>{members.length}</strong></div>
      <div><span>Recent non-success events</span><strong className={failureCount ? "executive-alert" : ""}>{failureCount}</strong></div>
      <label className="executive-threshold">Alert below quality
        <span><input aria-label="Data quality alert threshold" type="number" min="0" max="100" step="1" value={healthThreshold} onChange={event => {
          const next = Number(event.target.value);
          if (event.target.value !== "" && Number.isFinite(next) && next >= 0 && next <= 100) setHealthThreshold(next);
        }} />%</span>
        <small>Applies to this dashboard view</small>
      </label>
      <div><span>Sources below threshold</span><strong className={thresholdAlertCount ? "executive-alert" : ""}>{thresholdAlertCount}</strong></div>
    </section>}

    <section className="executive-kpis" aria-label="Executive key performance indicators">
      <article className="executive-kpi">
        <span>Dated {insight.metric_name}</span>
        <strong>{formatDashboardNumber(model.total, insight.metric_currency)}</strong>
        <small>{model.total === null ? "No dated series" : `${model.monthly.length} periods · actual`}</small>
        <Sparkline values={latestValues} />
        <span className="executive-target-note">Target not configured</span>
      </article>
      <article className="executive-kpi">
        <span>Latest period change</span>
        <strong className={model.periodDelta === null ? "" : model.periodDelta >= 0 ? "executive-positive" : "executive-negative"}>
          {model.periodDeltaPct === null ? "—" : `${model.periodDeltaPct >= 0 ? "+" : ""}${formatDashboardNumber(model.periodDeltaPct)}%`}
        </strong>
        <small>{model.latest && model.previous ? `${model.latest.label} vs ${model.previous.label}` : "No comparable baseline"}</small>
        <Sparkline values={percentChanges} />
        <span className="executive-target-note">Target not configured</span>
      </article>
      <article className="executive-kpi">
        <span>Records analyzed</span>
        <strong>{formatDashboardNumber(insight.dataset_row_count)}</strong>
        <small>Current source snapshot</small>
        <Sparkline values={[]} />
        <span className="executive-target-note">History unavailable</span>
      </article>
      <article className="executive-kpi">
        <span>Data health</span>
        <strong>{formatDashboardNumber(quality)}%</strong>
        <small>{quality >= healthThreshold ? "At or above quality threshold" : "Below quality threshold"}</small>
        <div className="executive-health-track" role="img" aria-label={`Data health ${quality} percent; threshold ${healthThreshold} percent`}>
          <span style={{ width: `${Math.min(100, Math.max(0, quality))}%` }} />
          <i style={{ left: `${healthThreshold}%` }} />
        </div>
        <span className="executive-target-note">Threshold {healthThreshold}%</span>
      </article>
    </section>

    <div className="executive-row executive-row-trend">
      <article className="surface-card executive-panel">
        <div className="executive-panel-heading"><div><h3>Trend & forecast</h3><p>Observed monthly totals · forecast intervals are not included in the role summary.</p></div><span className="tiny-tag">{model.monthly.length} periods</span></div>
        {model.monthly.length > 1 ? <Suspense fallback={<div className="executive-chart-skeleton" role="status">Loading trend chart…</div>}>
          <ExecutiveCharts kind="trend" data={model.monthly} currency={insight.metric_currency} />
        </Suspense> : <div className="executive-chart-empty">At least two dated periods are needed for a trend.</div>}
      </article>
      <article className="surface-card executive-panel">
        <div className="executive-panel-heading"><div><h3>Contribution bridge</h3><p>Leading category totals; this is contribution, not period variance.</p></div><span className="tiny-tag">{model.categories.length} categories</span></div>
        {model.categories.length > 0 ? <Suspense fallback={<div className="executive-chart-skeleton" role="status">Loading bridge chart…</div>}>
          <ExecutiveCharts kind="bridge" data={model.categories} currency={insight.metric_currency} />
        </Suspense> : <div className="executive-chart-empty">No categories match the current filters.</div>}
      </article>
    </div>

    <div className="executive-row executive-row-analysis">
      <article className="surface-card executive-panel">
        <div className="executive-panel-heading"><div><h3>Segment performance quadrants</h3><p>Row count × mean · median crosshairs</p></div><span className="tiny-tag">{model.scatter.length} groups</span></div>
        {role === "analyst" && model.scatter.length > 1 ? <Suspense fallback={<div className="executive-chart-skeleton" role="status">Loading segment chart…</div>}>
          <ExecutiveCharts kind="quadrant" data={model.scatter} medianX={model.medianX} medianY={model.medianY} currency={insight.metric_currency} />
        </Suspense> : <div className="executive-chart-empty">{role === "analyst" ? "Grouped numeric summaries are not available." : "Segment-level exploratory details are restricted to Analyst workspaces."}</div>}
      </article>
      <article className="surface-card executive-panel">
        <div className="executive-panel-heading"><div><h3>Pareto concentration</h3><p>Largest available categories · cumulative share of this displayed slice</p></div><span className="tiny-tag">80% guide</span></div>
        {model.pareto.length > 0 && model.concentrationCount !== null ? <Suspense fallback={<div className="executive-chart-skeleton" role="status">Loading Pareto chart…</div>}>
          <ExecutiveCharts kind="pareto" data={model.pareto} currency={insight.metric_currency} />
        </Suspense> : <div className="executive-chart-empty">A Pareto view needs positive, non-negative category totals.</div>}
      </article>
    </div>

    <section className="surface-card executive-variance" aria-labelledby="executive-variance-title">
      <div className="executive-table-heading">
        <div><h3 id="executive-variance-title">Segment variance</h3><p>Targets are not part of this role summary; actuals are shown without inferred variance.</p></div>
        <div className="executive-table-controls" role="group" aria-label="Mover order">
          <button className={moverOrder === "top" ? "selected" : ""} type="button" aria-pressed={moverOrder === "top"} onClick={() => setMoverOrder("top")}>Top movers</button>
          <button className={moverOrder === "bottom" ? "selected" : ""} type="button" aria-pressed={moverOrder === "bottom"} onClick={() => setMoverOrder("bottom")}>Bottom movers</button>
        </div>
      </div>
      <div className="executive-table-scroll" ref={tableViewport} onScroll={onTableScroll} role="region" aria-label="Virtualized executive variance table" tabIndex={0}>
        <table role="table" aria-rowcount={rows.length + 1}>
          <thead><tr role="row"><th role="columnheader">Segment</th><th role="columnheader">Actual</th><th role="columnheader">Target</th><th role="columnheader">Var $</th><th role="columnheader">Var %</th><th role="columnheader">Sparkline</th><th role="columnheader">RAG</th></tr></thead>
          <tbody>
            {topSpace > 0 && <tr aria-hidden="true"><td colSpan={7} style={{ height: topSpace, padding: 0, border: 0 }} /></tr>}
            {visibleRows.map(point => <tr key={point.label} style={{ height: rowHeight }}>
              <td><button className="executive-segment" type="button" aria-pressed={segment === point.label} onClick={() => setSegment(current => current === point.label ? "" : point.label)}>{point.label}</button></td>
              <td>{formatDashboardNumber(point.value, insight.metric_currency)}</td>
              <td>—</td><td>—</td><td>—</td>
              <td><span className="executive-history-missing">History unavailable</span></td>
              <td><span className="executive-rag">No target</span></td>
            </tr>)}
            {bottomSpace > 0 && <tr aria-hidden="true"><td colSpan={7} style={{ height: bottomSpace, padding: 0, border: 0 }} /></tr>}
            {!rows.length && <tr><td colSpan={7} className="executive-empty-row">No segments match the current filters.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="executive-table-footer">
        <span role="status">{rows.length} available category rows · selecting a segment filters the dashboard</span>
        {segment && <AnimatedButton variant="secondary" type="button" onClick={() => setSegment("")}>Clear segment filter</AnimatedButton>}
      </div>
    </section>
  </section>;
}

export function ExecutiveDashboard(props: Props) {
  return <Suspense fallback={<Skeleton />}><Dashboard {...props} /></Suspense>;
}

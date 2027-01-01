import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Rectangle, Tooltip, XAxis, YAxis } from "recharts";
import { MoreHorizontal } from "lucide-react";
import { reportAuthorCounts } from "./workspaceModel";

type Role = "admin" | "analyst" | "stakeholder";
type SeriesPoint = { label: string; value: number };
type Exploratory = {
  histogram: { label: string; count: number; metric: string }[];
  correlation_matrix: { name: string; values: { column: string; value: number | null }[] }[];
  grouped_summary: { label: string; count: number; mean: number; median: number; iqr: number; standard_deviation: number }[];
  word_frequency: { word: string; count: number }[];
  ngrams: { phrase: string; count: number }[];
  tf_idf_keyphrases: { term: string; tf_idf: number }[];
  entity_candidates: { entity: string; count: number }[];
  sentiment_distribution: { positive: number; neutral: number; negative: number };
};
type Insight = {
  metric_name: string;
  metric_currency: boolean;
  charts: { category_series: SeriesPoint[]; monthly_series: SeriesPoint[] };
  quality_score: { overall: number };
  exploratory?: Exploratory;
};

const fmt = new Intl.NumberFormat("en-US");
const roleLabels: Record<Role, string> = { admin: "Admin", analyst: "Analyst", stakeholder: "Stakeholder" };

export function EdaCards({ exploratory, metricLabel, formatMetric }: {
  exploratory: Exploratory | undefined;
  metricLabel: string;
  formatMetric: (value: string | number) => string;
}) {
  if (!exploratory) return null;
  const { histogram, correlation_matrix: correlations, grouped_summary: groups, word_frequency: words, ngrams, tf_idf_keyphrases: keyphrases, entity_candidates: entities, sentiment_distribution: sentiment } = exploratory;
  return <section className="eda-grid" aria-label="Recommended exploratory analysis">
    {histogram.length > 0 && <article className="surface-card eda-card"><div className="section-heading"><div><p className="overline">NUMERICAL DISTRIBUTION</p><h2>{metricLabel} histogram</h2></div><span className="tiny-tag">Distribution</span></div><div className="eda-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={histogram} margin={{ top: 8, right: 8, bottom: 8, left: 4 }}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 8 }} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} allowDecimals={false} /><Tooltip contentStyle={{ borderRadius: 10, border: "1px solid var(--line)", backgroundColor: "var(--paper)", color: "var(--ink)" }} /><Bar animationDuration={280} animationBegin={0} isAnimationActive={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} dataKey="count" fill="var(--chart-primary)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div></article>}
    {groups.length > 0 && <article className="surface-card eda-card"><div className="section-heading"><div><p className="overline">CATEGORY × MEASURE</p><h2>Grouped summary</h2></div><span className="tiny-tag">Mean · median · IQR</span></div><div className="table-scroll eda-table"><table><thead><tr><th>Group</th><th>Rows</th><th>Mean</th><th>Median</th><th>IQR</th><th>Std dev</th></tr></thead><tbody>{groups.map((group) => <tr key={group.label}><td>{group.label}</td><td>{fmt.format(group.count)}</td><td>{formatMetric(group.mean)}</td><td>{formatMetric(group.median)}</td><td>{formatMetric(group.iqr)}</td><td>{formatMetric(group.standard_deviation)}</td></tr>)}</tbody></table></div></article>}
    {correlations.length > 1 && <article className="surface-card eda-card"><div className="section-heading"><div><p className="overline">NUMERICAL RELATIONSHIPS</p><h2>Correlation heatmap</h2></div><span className="tiny-tag">Pearson r</span></div><div className="table-scroll eda-table"><table className="correlation-table"><thead><tr><th>Field</th>{correlations.map((row) => <th key={row.name}>{row.name}</th>)}</tr></thead><tbody>{correlations.map((row) => <tr key={row.name}><th>{row.name}</th>{row.values.map((cell) => <td key={cell.column} style={cell.value === null ? undefined : { backgroundColor: cell.value >= 0 ? `rgba(111, 151, 70, ${Math.abs(cell.value) * .32})` : `rgba(186, 112, 90, ${Math.abs(cell.value) * .32})` }}>{cell.value === null ? "—" : cell.value.toFixed(2)}</td>)}</tr>)}</tbody></table></div></article>}
    {words.length > 0 && <article className="surface-card eda-card"><div className="section-heading"><div><p className="overline">TEXT CORPUS</p><h2>Frequent terms & sentiment</h2></div><span className="tiny-tag">Heuristic NLP</span></div><div className="eda-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={words.slice(0, 8)} layout="vertical" margin={{ top: 4, right: 8, bottom: 4, left: 4 }}><XAxis type="number" hide /><YAxis type="category" dataKey="word" width={76} axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} /><Tooltip contentStyle={{ borderRadius: 10, border: "1px solid var(--line)", backgroundColor: "var(--paper)", color: "var(--ink)" }} /><Bar animationDuration={280} animationBegin={0} isAnimationActive={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} dataKey="count" fill="var(--chart-primary)" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer></div><div className="sentiment-row"><span>Positive <b>{sentiment.positive}</b></span><span>Neutral <b>{sentiment.neutral}</b></span><span>Negative <b>{sentiment.negative}</b></span></div><div className="text-enrichment"><span>Keyphrases: {keyphrases.slice(0, 5).map((item) => item.term).join(", ") || "—"}</span><span>Frequent n-grams: {ngrams.slice(0, 4).map((item) => item.phrase).join(", ") || "—"}</span><span>Entity candidates: {entities.slice(0, 5).map((item) => item.entity).join(", ") || "—"}</span></div></article>}
  </section>;
}

export function RoleVisualizations({ role, insight, datasets, reports }: {
  role: Role;
  insight: (Insight & { metric_name: string; charts: Insight["charts"] }) | null;
  datasets: { name: string; quality_score: { overall: number }; row_count: number }[];
  reports: { author_role: Role }[];
}) {
  const tooltipStyle = { borderRadius: 8, border: "1px solid var(--line)", backgroundColor: "var(--paper)", color: "var(--ink)" };
  if (role === "admin") {
    const qualityData = datasets.map((dataset) => ({ name: dataset.name.length > 14 ? `${dataset.name.slice(0, 13)}…` : dataset.name, quality: dataset.quality_score.overall, rows: dataset.row_count }));
    const roleData = reportAuthorCounts(reports).map(({ role: authorRole, value, }, index) => ({ name: roleLabels[authorRole], value, fill: ["#2563eb", "#60a5fa", "#93c5fd"][index] }));
    return <section className="role-visual-grid" aria-label="Admin governance visualizations">
      <article className="surface-card role-chart-card"><div className="section-heading"><div><p className="overline">DATA GOVERNANCE</p><h2>Source health by dataset</h2></div><span className="tiny-tag">{datasets.length} sources</span></div>{qualityData.length ? <div className="role-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={qualityData} margin={{ top: 8, right: 8, left: -20, bottom: 4 }}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} /><YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} /><Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [name === "quality" ? `${value}%` : fmt.format(Number(value)), name === "quality" ? "Health" : "Rows"]} /><Bar animationDuration={280} animationBegin={0} isAnimationActive={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} dataKey="quality" fill="var(--chart-primary)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div> : <div className="role-chart-empty">Upload a source to see governance coverage.</div>}</article>
      <article className="surface-card role-chart-card"><div className="section-heading"><div><p className="overline">WORKSPACE OUTPUT</p><h2>Report authorship mix</h2></div><span className="tiny-tag">Published briefs</span></div>{reports.length ? <div className="role-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie animationDuration={280} animationBegin={0} isAnimationActive={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} data={roleData} dataKey="value" nameKey="name" innerRadius="55%" outerRadius="78%" paddingAngle={3}><Cell fill="#2563eb" /><Cell fill="#60a5fa" /><Cell fill="#93c5fd" /></Pie><Tooltip contentStyle={tooltipStyle} /></PieChart></ResponsiveContainer><div className="role-legend">{roleData.map((item) => <span key={item.name}><i style={{ background: item.fill }} />{item.name}<b>{item.value}</b></span>)}</div></div> : <div className="role-chart-empty">Published reports will appear here.</div>}</article>
    </section>;
  }
  if (role === "analyst") {
    const histogram = insight?.exploratory?.histogram ?? [];
    const groups = (insight?.exploratory?.grouped_summary ?? []).slice(0, 6);
    return <section className="role-visual-grid" aria-label="Analyst analysis visualizations">
      <article className="surface-card role-chart-card"><div className="section-heading"><div><p className="overline">DISTRIBUTION CHECK</p><h2>Where values cluster</h2></div><span className="tiny-tag">{insight?.metric_name ?? "Metric"}</span></div>{histogram.length ? <div className="role-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={histogram} margin={{ top: 8, right: 8, left: -20, bottom: 4 }}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 8 }} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} allowDecimals={false} /><Tooltip contentStyle={tooltipStyle} /><Bar animationDuration={280} animationBegin={0} isAnimationActive={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} dataKey="count" fill="var(--chart-primary)" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div> : <div className="role-chart-empty">Choose a numeric source to inspect its distribution.</div>}</article>
      <article className="surface-card role-chart-card"><div className="section-heading"><div><p className="overline">SEGMENT COMPARISON</p><h2>Average by group</h2></div><span className="tiny-tag">Mean</span></div>{groups.length ? <div className="role-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={groups} layout="vertical" margin={{ top: 4, right: 10, left: 12, bottom: 4 }}><CartesianGrid stroke="var(--chart-grid)" horizontal={false} /><XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} /><YAxis type="category" dataKey="label" width={70} axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} /><Tooltip contentStyle={tooltipStyle} /><Bar animationDuration={280} animationBegin={0} isAnimationActive={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} dataKey="mean" fill="#60a5fa" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer></div> : <div className="role-chart-empty">A category and numeric field are needed for comparison.</div>}</article>
    </section>;
  }
  const monthly = insight?.charts.monthly_series ?? [];
  const categories = (insight?.charts.category_series ?? []).slice(0, 5);
  return <section className="role-visual-grid" aria-label="Stakeholder decision visualizations">
    <article className="surface-card role-chart-card"><div className="section-heading"><div><p className="overline">DECISION TREND</p><h2>Verified movement over time</h2></div><span className="tiny-tag">Monthly</span></div>{monthly.length > 1 ? <div className="role-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={monthly} margin={{ top: 8, right: 8, left: -20, bottom: 4 }}><CartesianGrid stroke="var(--chart-grid)" vertical={false} /><XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} /><YAxis axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} /><Tooltip contentStyle={tooltipStyle} /><Line animationDuration={380} animationBegin={0} isAnimationActive={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} type="monotone" dataKey="value" stroke="var(--chart-primary)" strokeWidth={2.5} dot={false} /></LineChart></ResponsiveContainer></div> : <div className="role-chart-empty">A verified time series will appear after dated records are available.</div>}</article>
    <article className="surface-card role-chart-card"><div className="section-heading"><div><p className="overline">WHAT DRIVES THE RESULT</p><h2>Leading categories</h2></div><span className="tiny-tag">Top five</span></div>{categories.length ? <div className="role-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={categories} layout="vertical" margin={{ top: 4, right: 10, left: 12, bottom: 4 }}><CartesianGrid stroke="var(--chart-grid)" horizontal={false} /><XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} /><YAxis type="category" dataKey="label" width={80} axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 9 }} /><Tooltip contentStyle={tooltipStyle} /><Bar animationDuration={280} animationBegin={0} isAnimationActive={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} dataKey="value" fill="#2563eb" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer></div> : <div className="role-chart-empty">Category comparisons will appear when the report has segments.</div>}</article>
  </section>;
}

export function OverviewCharts({ monthlyData, categoryData, metricLabel, totalAmount, isCurrency, formatMetric, bestCategory, onOpenCatalog }: {
  monthlyData: SeriesPoint[];
  categoryData: SeriesPoint[];
  metricLabel: string;
  totalAmount: number;
  isCurrency: boolean;
  formatMetric: (value: string | number) => string;
  bestCategory?: SeriesPoint;
  onOpenCatalog: () => void;
}) {
  return <section className="chart-grid">
    <article className="surface-card trend-card">
      <div className="section-heading"><div><p className="overline">PERFORMANCE</p><h2>{`${metricLabel.charAt(0).toUpperCase()}${metricLabel.slice(1)} over time`}</h2></div><span className="tiny-tag"><span /> Verified data</span></div>
      <div className="chart-total">{formatMetric(totalAmount)}<span> tracked</span></div>
      {monthlyData.length > 1 ? <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><BarChart data={monthlyData} margin={{ top: 10, right: 12, left: 4, bottom: 0 }}>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 11 }} dy={10} />
        <YAxis axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 11 }} tickFormatter={(value: number) => compactMetric(value, isCurrency)} width={72} />
        <Tooltip cursor={{ stroke: "var(--accent)", strokeWidth: 1 }} formatter={(value) => [formatMetric(Number(value)), metricLabel]} contentStyle={{ borderRadius: 12, border: "1px solid var(--line)", backgroundColor: "var(--paper)", color: "var(--ink)", boxShadow: "0 10px 24px #17251d12" }} />
        <Bar isAnimationActive={false} dataKey="value" fill="var(--chart-primary)" maxBarSize={14} shape={(props) => <Rectangle {...props} radius={[4, 4, 0, 0]} className={`staggered-bar ${Number(props.value) < 0 ? "negative" : ""}`} style={{ animationDelay: `${Math.min(props.index, 12) * 22}ms` }} />} />
      </BarChart></ResponsiveContainer></div> : <div className="empty-chart">There are not enough dated records for a trend yet.</div>}
      <div className="chart-footnote"><span><span className="legend-dot green" />{metricLabel}</span><span>Monthly {isCurrency ? "· USD" : ""}</span></div>
    </article>
    <article className="surface-card category-card">
      <div className="section-heading"><div><p className="overline">WHERE IT'S COMING FROM</p><h2>Category mix</h2></div><button className="icon-quiet" onClick={onOpenCatalog} aria-label="Open data catalog"><MoreHorizontal size={19} /></button></div>
      {categoryData.length ? <div className="category-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={categoryData.slice(0, 5)} layout="vertical" margin={{ left: 4, right: 14, top: 4, bottom: 0 }} barCategoryGap={16}>
        <CartesianGrid stroke="var(--chart-grid)" horizontal={false} />
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="label" width={94} axisLine={false} tickLine={false} tick={{ fill: "var(--chart-tick)", fontSize: 11.5 }} tickFormatter={(label: string) => label.length > 16 ? `${label.slice(0, 15)}…` : label} />
        <Tooltip formatter={(value) => [formatMetric(Number(value)), metricLabel]} cursor={{ fill: "var(--chart-hover)" }} contentStyle={{ borderRadius: 12, border: "1px solid var(--line)", backgroundColor: "var(--paper)", color: "var(--ink)" }} />
        <Bar animationDuration={280} animationBegin={0} isAnimationActive={!window.matchMedia("(prefers-reduced-motion: reduce)").matches} dataKey="value" fill="var(--chart-primary)" radius={[0, 5, 5, 0]} maxBarSize={15} />
      </BarChart></ResponsiveContainer></div> : <div className="empty-chart">No category comparison available.</div>}
      <div className="category-foot"><span className="legend-dot green" /> Top category contributes <b>{bestCategory && totalAmount ? `${Math.round(bestCategory.value / totalAmount * 100)}%` : "—"}</b> of tracked {metricLabel}</div>
    </article>
  </section>;
}

function compactMetric(value: number, currency: boolean) {
  const magnitude = Math.abs(value);
  const prefix = currency ? "$" : "";
  if (magnitude >= 1_000_000) return `${prefix}${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (magnitude >= 1_000) return `${prefix}${(value / 1_000).toFixed(magnitude >= 10_000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return currency ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Number(value) || 0) : fmt.format(value);
}

export function QueryResultChart({ column, points }: { column: string; points: { row: number; value: number | null }[] }) {
  return <ResponsiveContainer width="100%" height="100%">
    <LineChart data={points} accessibilityLayer aria-label={`Query result preview for ${column}`}>
      <XAxis dataKey="row" hide />
      <YAxis domain={["auto", "auto"]} hide />
      <Tooltip labelFormatter={row => `Row ${row}`} formatter={value => [fmt.format(Number(value)), column]} />
      <Line dataKey="value" stroke="var(--chart-primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
    </LineChart>
  </ResponsiveContainer>;
}

import { BarChart3, ChartNoAxesCombined, Download, Filter, FolderOpen, Pin, Printer, RotateCcw, Save, Trash2, X } from "lucide-react";
import { analysisColors as colors, analysisPaint } from "./components/ChartPaint";
import { AnimatedButton } from "./components/motion/AnimatedButton";
import { ReactNode, useEffect, useState } from 'react';
import './enterpriseAnalysis.css';
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, Treemap, XAxis, YAxis } from 'recharts';

type Point = { label: string; value: number; count?: number; cumulative?: number | null };
type Schema = { name: string; semantic: string; missing: number; distinct: number };
type CustomChart = {
  type: 'bar' | 'line' | 'area' | 'pie' | 'scatter';
  x: string;
  y: string | null;
  aggregation: 'SUM' | 'AVG' | 'MEDIAN' | 'COUNT' | 'P90' | 'YOY_PCT';
  data: { label: string; value: number | null; count: number }[];
  points: { x: number; y: number; index: number }[];
  truncated: boolean;
};
type BuilderOptions = Pick<CustomChart, 'type' | 'x' | 'y' | 'aggregation'>;
type CohortOptions = { entity: string; cohortDate: string; activityDate: string };
type Analysis = {
  dataset: { id: string; name: string; created_at: string; sourceRows: number };
  schema: Schema[]; mapping: { metric: string | null; dimension: string | null; date: string | null; second: string | null; segment: string | null };
  rowCount: number; dictionary: Record<string, string>; recommendations: string[]; recommendationDetails: { kind: string; score: number; rationale: string }[]; filterOptions: Record<string, string[]>;
  customChart: CustomChart | null; cohortRetention: { cohort: string; size: number; periods: { period: number; active: number; retention: number }[] }[];
  stats: Record<string, number | null>;
  kpi: { actual: number; latest: number | null; previous: number | null; delta: number | null; deltaPct: number | null; target: number | null; variance: number | null };
  ranking: Point[]; rankingTruncated: boolean; composition: Point[];
  trend: (Point & { open: number | null; high: number | null; low: number | null; close: number | null })[];
  forecast: (Point & { scenario: number; low80: number; high80: number; low95: number; high95: number })[];
  histogram: { label: string; count: number }[];
  distributions: { label: string; min: number; max: number; p25: number; median: number; p75: number; outliers: number; whiskerLow: number; whiskerHigh: number; density: { x: number; density: number }[]; rug: number[] }[];
  decomposition: { label: string; trend: number; seasonal: number; residual: number }[];
  stacked: { label: string; values: { category: string; value: number }[] }[];
  shifts: { label: string; previous: number; current: number; delta: number }[];
  matrixCells: { category: string; segment: string; value: number; count: number }[];
  inference: { meanCI: { low: number; high: number; method: string } | null; hypothesis: { groups: string[]; test: { p: number; t: number; df: number; method: string } | null } | null; contingency: { statistic: number; df: number; p: number; sparse: boolean; method: string } | null };
  scatter: { x: number; y: number; index: number }[];
  relation: { slope: number; intercept: number; pearson: number | null } | null;
  matrix: { name: string; values: { name: string; pearson: number | null; spearman: number | null; count: number }[] }[];
  text: { terms: Point[]; sentiment: Record<string, number> };
  geo: { lat: number; lon: number; value: number | null; index: number }[];
  quality: { duplicates: number; anomalies: { index: number; value: number; z: number | null }[]; missing: { name: string; count: number }[] };
  evidence: { index: number; row: Record<string, unknown> }[]; evidenceTruncated: boolean;
};
type Options = { metric?: string; dimension?: string; date?: string; second?: string; segment?: string; bins?: number; scenario?: number; target?: number; start?: string; end?: string; filters?: Record<string, string>; builder?: BuilderOptions; cohort?: CohortOptions; testGroups?: { left: string; right: string } };
type PinnedWidget = { id: string; title: string; chart: CustomChart };
const fmt = (n: number | null | undefined) => n === null || n === undefined ? '—' : new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, notation: Math.abs(n) >= 1e7 ? 'compact' : 'standard' }).format(n);
const tooltip = { background: 'var(--paper)', border: '1px solid var(--line)', color: 'var(--ink)', borderRadius: 8, fontSize: 12 };
function Panel({ title, note, why, children }: { title: string; note?: string; why?: string; children: ReactNode }) {
  return <article className="surface-card analysis-panel"><h3>{title}</h3>{why && <span className="analysis-why" title={why} aria-label={`Why this visual? ${why}`}>Why this visual?</span>}{note && <p>{note}</p>}{children}</article>;
}
function Chart({ children }: { children: ReactNode }) { return <div className="analysis-chart"><ResponsiveContainer width="100%" height="100%">{children as React.ReactElement}</ResponsiveContainer></div>; }
function CustomVisualization({ chart }: { chart: CustomChart }) {
  if (chart.type === 'scatter') return <Chart><ScatterChart><CartesianGrid stroke="var(--line)" /><XAxis type="number" dataKey="x" name={chart.x} tickFormatter={fmt} /><YAxis type="number" dataKey="y" name={chart.y ?? 'Y'} tickFormatter={fmt} /><Tooltip contentStyle={tooltip} /><Scatter data={chart.points} fill={analysisPaint(1)} isAnimationActive="auto" animationDuration={360} /></ScatterChart></Chart>;
  if (chart.type === 'pie') return <Chart><PieChart><Pie data={chart.data.filter(point => point.value !== null)} dataKey="value" nameKey="label" innerRadius="35%" outerRadius="80%" isAnimationActive="auto" animationDuration={360}>{chart.data.map((point, index) => <Cell key={point.label} fill={analysisPaint(index)} />)}</Pie><Tooltip contentStyle={tooltip} /></PieChart></Chart>;
  return <Chart><ComposedChart data={chart.data}><CartesianGrid stroke="var(--line)" /><XAxis dataKey="label" minTickGap={35} /><YAxis width={65} tickFormatter={fmt} /><Tooltip contentStyle={tooltip} />{chart.type === 'line' ? <Line dataKey="value" stroke={colors[0]} dot={false} isAnimationActive="auto" animationDuration={360} /> : chart.type === 'area' ? <Area dataKey="value" stroke={colors[0]} fill={analysisPaint(0)} fillOpacity={.2} isAnimationActive="auto" animationDuration={360} /> : <Bar dataKey="value" fill={analysisPaint(0)} isAnimationActive="auto" animationDuration={360} />}</ComposedChart></Chart>;
}
function csvCell(value: unknown) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
function saveFile(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function EnterpriseAnalysis({ datasetId, revision, request }: { datasetId: string; revision?: string; request: <T>(url: string, init?: RequestInit) => Promise<T> }) {
  const [options, setOptions] = useState<Options>({});
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [mode, setMode] = useState<'ai' | 'analyst' | 'hybrid'>('ai');
  const [builderDraft, setBuilderDraft] = useState<BuilderOptions>({ type: 'bar', x: '', y: null, aggregation: 'SUM' });
  const [cohortDraft, setCohortDraft] = useState<CohortOptions>({ entity: '', cohortDate: '', activityDate: '' });
  const [testGroupDraft, setTestGroupDraft] = useState<{ left: string; right: string }>({ left: '', right: '' });
  const [filterField, setFilterField] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [pinned, setPinned] = useState<PinnedWidget[]>([]);
  const [showFinalReport, setShowFinalReport] = useState(false);
  const [activeTool, setActiveTool] = useState<'ab' | 'outliers' | 'waterfall' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sort, setSort] = useState('desc');
  const [chartMode, setChartMode] = useState('bar');
  const [correlation, setCorrelation] = useState<'pearson' | 'spearman'>('pearson');
  const [evidence, setEvidence] = useState(false);
  const [wordCloud, setWordCloud] = useState(false);
  const [stackMode, setStackMode] = useState('stack');
  const [distributionMode, setDistributionMode] = useState('box');
  const [asOf, setAsOf] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    const timer = window.setTimeout(() => {
      request<{ analysis: Analysis }>(`/api/datasets/${encodeURIComponent(datasetId)}/analysis`, { method: 'POST', body: JSON.stringify(options) })
        .then(result => { if (active) { setAnalysis(result.analysis); setAsOf(new Date().toISOString()); } })
        .catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : 'Analysis failed.'); })
        .finally(() => { if (active) setLoading(false); });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [datasetId, options, request, retry]);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const savedEndpoint = `/api/datasets/${encodeURIComponent(datasetId)}/saved-analysis`;
  const accessSavedAnalysis = async (save: boolean) => {
    setSaveBusy(true);
    setSaveMessage('');
    try {
      const result = await request<{ saved: { options: Options } | null; stale?: boolean }>(savedEndpoint,
        save ? { method: 'PUT', body: JSON.stringify({ options, revision }) } : undefined);
      if (!save && result.saved) setOptions(result.saved.options);
      setSaveMessage(save ? 'Analysis settings saved.' : result.saved ? 'Saved settings loaded.'
        : result.stale ? 'The dataset changed since these settings were saved.' : 'No saved settings for this dataset.');
    } catch (reason) {
      setSaveMessage(reason instanceof Error ? reason.message : 'Could not access saved settings.');
    } finally {
      setSaveBusy(false);
    }
  };
  const change = (patch: Partial<Options>) => setOptions(current => ({ ...current, ...patch }));
  if (!analysis) return <section className="enterprise-analysis"><p role={error ? 'alert' : 'status'}>{error || 'Profiling schema and calculating analytics…'}</p>{error && <AnimatedButton variant="secondary" icon={RotateCcw} onClick={() => setRetry(n => n + 1)}>Retry analysis</AnimatedButton>}</section>;
  const a = analysis;
  const ranking = [...a.ranking].sort((x, y) => sort === 'alpha' ? x.label.localeCompare(y.label) : sort === 'asc' ? x.value - y.value : y.value - x.value);
  const fields = (semantic: string) => a.schema.filter(c => c.semantic.startsWith(semantic));
  const dimensions = a.schema.filter(c => ['categorical_low_card', 'categorical_high_card', 'geo_region'].includes(c.semantic));
  const filterCategory = (label: string) => { if (a.mapping.dimension) change({ filters: { ...options.filters, [a.mapping.dimension]: label } }); };
  const numericFields = fields('numeric_');
  const timestampFields = fields('timestamp');
  const entityFields = a.schema.filter(field => ['id_key', 'categorical_high_card'].includes(field.semantic));
  const chartX = builderDraft.x || (builderDraft.type === 'scatter' ? numericFields[0]?.name : a.mapping.dimension) || '';
  const chartY = builderDraft.y || a.mapping.metric || numericFields.find(field => field.name !== chartX)?.name || null;
  const chartSchema = builderDraft.type === 'scatter' ? numericFields : a.schema.filter(field => field.semantic !== 'unstructured_text');
  const cohortEntity = cohortDraft.entity || entityFields[0]?.name || '';
  const cohortDate = cohortDraft.cohortDate || timestampFields[0]?.name || '';
  const activityDate = cohortDraft.activityDate || timestampFields.find(field => field.name !== cohortDate)?.name || '';
  const testGroupOptions = a.filterOptions[options.dimension ?? a.mapping.dimension ?? ''] ?? a.ranking.map(point => point.label);
  const testGroupLeft = testGroupDraft.left || a.inference.hypothesis?.groups[0] || testGroupOptions[0] || '';
  const testGroupRight = testGroupDraft.right || a.inference.hypothesis?.groups[1] || testGroupOptions.find(value => value !== testGroupLeft) || '';
  const pinId = (chart: CustomChart) => JSON.stringify({ type: chart.type, x: chart.x, y: chart.y, aggregation: chart.aggregation, filters: options.filters ?? {}, start: options.start ?? '', end: options.end ?? '' });
  const applyBuilder = () => {
    if (!chartX || (builderDraft.aggregation !== 'COUNT' && !chartY)) return;
    change({ builder: { ...builderDraft, x: chartX, y: builderDraft.aggregation === 'COUNT' ? builderDraft.y : chartY } });
  };
  const togglePin = (title: string, chart: CustomChart) => {
    const id = pinId(chart);
    setPinned(current => current.some(widget => widget.id === id)
      ? current.filter(widget => widget.id !== id)
      : [...current, { id, title, chart }]);
  };
  const isPinned = (chart: CustomChart) => pinned.some(widget => widget.id === pinId(chart));
  const recommendedVisual = (kind: string): { title: string; chart: CustomChart } | null => {
    const make = (title: string, chart: CustomChart): { title: string; chart: CustomChart } => ({ title, chart });
    if (kind === 'trend' && a.trend.length) return make('Observed monthly trend', { type: 'line', x: a.mapping.date ?? 'month', y: a.mapping.metric, aggregation: 'SUM', data: a.trend.map(point => ({ label: point.label, value: point.value, count: point.count ?? 0 })), points: [], truncated: false });
    if (kind === 'ranking' && a.ranking.length) return make('Category ranking', { type: 'bar', x: a.mapping.dimension ?? 'category', y: a.mapping.metric, aggregation: 'SUM', data: a.ranking.slice(0, 100).map(point => ({ label: point.label, value: point.value, count: point.count ?? 0 })), points: [], truncated: a.ranking.length > 100 });
    if (kind === 'composition' && a.composition.length) return make('Category composition', { type: 'pie', x: a.mapping.dimension ?? 'category', y: a.mapping.metric, aggregation: 'SUM', data: a.composition.map(point => ({ label: point.label, value: point.value, count: point.count ?? 0 })), points: [], truncated: false });
    if (kind === 'distribution' && a.histogram.length) return make('Numeric distribution', { type: 'bar', x: a.mapping.metric ?? 'value range', y: 'row count', aggregation: 'COUNT', data: a.histogram.map(point => ({ label: point.label, value: point.count, count: point.count })), points: [], truncated: false });
    if (kind === 'relationship' && a.scatter.length) return make('Measure relationship', { type: 'scatter', x: a.mapping.metric ?? 'X', y: a.mapping.second, aggregation: 'SUM', data: [], points: a.scatter, truncated: a.scatter.length >= 2000 });
    if (kind === 'correlation' && a.matrix.length) return make('Measure correlations', { type: 'bar', x: 'measure pair', y: 'Pearson r', aggregation: 'AVG', data: a.matrix.flatMap(row => row.values.filter(cell => cell.pearson !== null).map(cell => ({ label: `${row.name} × ${cell.name}`, value: cell.pearson, count: cell.count }))), points: [], truncated: false });
    if (kind === 'geospatial' && a.geo.length) return make('Coordinate locations', { type: 'scatter', x: 'longitude', y: 'latitude', aggregation: 'SUM', data: [], points: a.geo.map(point => ({ x: point.lon, y: point.lat, index: point.index })), truncated: a.geo.length >= 2000 });
    if (kind === 'text' && a.text.terms.length) return make('Recurring text terms', { type: 'bar', x: 'term', y: 'occurrences', aggregation: 'COUNT', data: a.text.terms.map(point => ({ label: point.label, value: point.value, count: point.value })), points: [], truncated: false });
    return null;
  };
  const pinCurrent = () => { if (a.customChart) togglePin(`${a.customChart.aggregation} ${a.customChart.y ?? 'records'} by ${a.customChart.x}`, a.customChart); };
  const shareTotal = a.ranking.reduce((total, point) => total + point.value, 0);
  const topThreeShare = shareTotal > 0 ? a.ranking.slice(0, 3).reduce((total, point) => total + point.value, 0) / shareTotal * 100 : null;
  const why = (kind: string) => ({
    trend: `${a.trend.length} calendar months are available for ${a.mapping.metric ?? 'record counts'}; missing months are included as zero.`,
    ranking: `${a.ranking.length} categories were grouped from ${a.rowCount} filtered rows${topThreeShare === null ? '' : `; the top three account for ${fmt(topThreeShare)}% of the total`}.`,
    distribution: `${fmt(a.stats.count)} numeric observations; ${fmt(a.stats.outliers)} values fall outside the 1.5×IQR fences.`,
    composition: `Non-negative category totals sum to ${fmt(shareTotal)}; the view shows the largest categories and remaining total.`,
    relationship: `${fmt(a.scatter.length)} displayed pairs; Pearson r = ${fmt(a.relation?.pearson)} (calculated over all valid pairs).`,
    correlation: `Pairwise correlations use complete observations; ${a.matrix.length} numeric fields are available.`,
    geospatial: `${a.geo.length} rows have valid latitude and longitude coordinates; no third-party map service is used.`,
    text: `${a.text.terms.length} recurring terms were found in available text fields; the sentiment lexicon is exploratory.`,
  } as Record<string, string>)[kind];
  const exportJson = () => saveFile('atlasiq-final-report.json', JSON.stringify({ asOf, mode, options, pinned, analysis: a }, null, 2), 'application/json');
  const exportCsv = () => saveFile('atlasiq-analysis.csv', [['section', 'label', 'value'], ...Object.entries(a.stats).map(([key, value]) => ['statistics', key, value]), ...a.ranking.map(p => ['ranking', p.label, p.value]), ...a.trend.map(p => ['monthly sum', p.label, p.value]), ...pinned.flatMap(widget => widget.chart.data.map(point => [`pinned: ${widget.title}`, point.label, point.value]))].map(row => row.map(csvCell).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  return <section className={`enterprise-analysis ${showFinalReport ? 'final-report-mode' : ''}`} aria-label="Enterprise analytics and final report" aria-busy={loading}>
    <div className="analysis-actions">
      <AnimatedButton variant="secondary" icon={BarChart3} disabled={saveBusy || loading || !!error || !revision} onClick={() => void accessSavedAnalysis(true)}>Save settings</AnimatedButton>
      <AnimatedButton variant="secondary" icon={BarChart3} disabled={saveBusy} onClick={() => void accessSavedAnalysis(false)}>Load saved settings</AnimatedButton>
      {saveMessage && <span role="status">{saveMessage}</span>}
    </div>
    <div className="analysis-heading"><div><p className="overline">DETERMINISTIC ANALYTICS · FINAL REPORT</p><h2>{a.dataset.name}</h2><p>{fmt(a.rowCount)} of {fmt(a.dataset.sourceRows)} source rows · Snapshot {asOf}</p></div><div className="analysis-actions"><AnimatedButton variant="secondary" icon={Download} disabled={loading || !!error} onClick={exportJson}>JSON</AnimatedButton><AnimatedButton variant="secondary" icon={Download} disabled={loading || !!error} onClick={exportCsv}>CSV</AnimatedButton><AnimatedButton variant="secondary" icon={Printer} disabled={loading || !!error} onClick={() => window.print()}>Print / PDF</AnimatedButton></div></div>
    <div className="analysis-mode-switch" role="group" aria-label="Analytics mode">
      {([['ai', 'AI Recommended'], ['analyst', 'Analyst Custom'], ['hybrid', 'Hybrid (AI + Manual Overrides)']] as const).map(([id, label]) => <button key={id} type="button" className={mode === id ? 'selected' : ''} aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>)}
    </div>
    <div className="analysis-filters">
      {(['metric', 'dimension', 'segment', 'date', 'second'] as const).map(key => <label key={key}>{key === 'second' ? 'Y measure' : key}<select value={options[key] ?? a.mapping[key] ?? ''} onChange={e => { if (key === 'dimension') { setTestGroupDraft({ left: '', right: '' }); change({ dimension: e.target.value, filters: {}, testGroups: undefined }); } else change({ [key]: e.target.value }); }}><option value="">Auto-map</option>{(key === 'dimension' || key === 'segment' ? dimensions : key === 'date' ? fields('timestamp') : fields('numeric_')).map(c => <option key={c.name}>{c.name}</option>)}</select></label>)}
      {a.mapping.date && <><label>From<input type="date" value={options.start ?? ''} onChange={e => change({ start: e.target.value })} /></label><label>Through<input type="date" value={options.end ?? ''} onChange={e => change({ end: e.target.value })} /></label></>}
      <label>Target<input type="number" min="0.01" step="any" value={options.target ?? ''} onChange={e => change({ target: e.target.value ? Number(e.target.value) : undefined })} /></label>
      <AnimatedButton variant="secondary" icon={BarChart3} onClick={() => setOptions({})}>Reset all</AnimatedButton>
    </div>
    {mode !== 'ai' && <Panel title="Analyst chart builder" note="Configure a deterministic chart from the filtered source rows. Your configuration remains intact when switching modes.">
      <div className="analysis-filters">
        <label>Chart type<select value={builderDraft.type} onChange={e => setBuilderDraft(current => ({ ...current, type: e.target.value as BuilderOptions['type'] }))}><option value="bar">Bar</option><option value="line">Line</option><option value="area">Area</option><option value="pie">Pie</option><option value="scatter">Scatter</option></select></label>
        <label>X field<select value={chartX} onChange={e => setBuilderDraft(current => ({ ...current, x: e.target.value }))}><option value="">Choose field</option>{chartSchema.map(field => <option key={field.name} value={field.name}>{field.name}</option>)}</select></label>
        <label>Y measure<select value={builderDraft.aggregation === 'COUNT' ? builderDraft.y ?? '' : builderDraft.y ?? chartY ?? ''} onChange={e => setBuilderDraft(current => ({ ...current, y: e.target.value || null }))}><option value="">Rows / no measure</option>{numericFields.map(field => <option key={field.name} value={field.name}>{field.name}</option>)}</select></label>
        <label>Aggregation<select value={builderDraft.aggregation} onChange={e => setBuilderDraft(current => ({ ...current, aggregation: e.target.value as BuilderOptions['aggregation'], ...(e.target.value === 'COUNT' ? { y: null } : {}) }))}><option value="SUM">SUM</option><option value="AVG">AVG</option><option value="MEDIAN">MEDIAN</option><option value="COUNT">COUNT</option><option value="P90">P90</option><option value="YOY_PCT" disabled={a.schema.find(field => field.name === chartX)?.semantic !== 'timestamp'}>YoY %</option></select></label>
        <label>Filter field<select value={filterField} onChange={e => { setFilterField(e.target.value); setFilterValue(''); }}><option value="">Choose dimension</option>{Object.keys(a.filterOptions).map(field => <option key={field} value={field}>{field}</option>)}</select></label>
        <label>Filter value<select value={filterValue} onChange={e => setFilterValue(e.target.value)} disabled={!filterField}><option value="">Choose value</option>{(a.filterOptions[filterField] ?? []).map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      </div>
      <div className="analysis-actions">
        <AnimatedButton variant="primary" icon={ChartNoAxesCombined} loading={loading} disabled={loading || !chartX || (builderDraft.aggregation !== 'COUNT' && !chartY) || (builderDraft.aggregation === 'YOY_PCT' && a.schema.find(field => field.name === chartX)?.semantic !== 'timestamp')} onClick={applyBuilder}>Calculate chart</AnimatedButton>
        <AnimatedButton variant="secondary" icon={BarChart3} disabled={!filterField || !filterValue || (Object.keys(options.filters ?? {}).length >= 10 && !options.filters?.[filterField])} onClick={() => change({ filters: { ...options.filters, [filterField]: filterValue } })}>Apply filter</AnimatedButton>
        <AnimatedButton variant="secondary" icon={FolderOpen} disabled={!pinned.length} aria-expanded={showFinalReport} onClick={() => setShowFinalReport(value => !value)}>Final Report ({pinned.length})</AnimatedButton>
      </div>
      {a.customChart && <Panel title={`${a.customChart.aggregation} ${a.customChart.y ?? 'records'} by ${a.customChart.x}`} note={`${a.customChart.data.length || a.customChart.points.length} plotted points${a.customChart.truncated ? ' · display capped' : ''}. Server-calculated from the current filters.`}>
        <CustomVisualization chart={a.customChart} />
        <AnimatedButton variant="secondary" icon={Pin} aria-pressed={isPinned(a.customChart)} onClick={pinCurrent}>{isPinned(a.customChart) ? 'Remove from Final Report' : 'Pin to Final Report'}</AnimatedButton>
      </Panel>}
      <div className="analysis-tool-actions" aria-label="On-demand analysis tools">
        <AnimatedButton variant="secondary" icon={BarChart3} aria-pressed={activeTool === 'ab'} onClick={() => setActiveTool(activeTool === 'ab' ? null : 'ab')}>A/B hypothesis test</AnimatedButton>
        <AnimatedButton variant="secondary" icon={BarChart3} aria-pressed={activeTool === 'outliers'} onClick={() => setActiveTool(activeTool === 'outliers' ? null : 'outliers')}>Outlier detection</AnimatedButton>
        <AnimatedButton variant="secondary" icon={BarChart3} aria-pressed={activeTool === 'waterfall'} onClick={() => setActiveTool(activeTool === 'waterfall' ? null : 'waterfall')}>Contribution bridge</AnimatedButton>
      </div>
      {activeTool === 'ab' && <div className="analysis-tool-result"><h3>Welch two-sample test</h3><div className="analysis-test-controls"><label>Group A<select value={testGroupLeft} onChange={event => setTestGroupDraft(current => ({ ...current, left: event.target.value }))}>{testGroupOptions.map(value => <option key={value} value={value}>{value}</option>)}</select></label><label>Group B<select value={testGroupRight} onChange={event => setTestGroupDraft(current => ({ ...current, right: event.target.value }))}>{testGroupOptions.filter(value => value !== testGroupLeft).map(value => <option key={value} value={value}>{value}</option>)}</select></label><AnimatedButton variant="secondary" icon={BarChart3} disabled={!testGroupLeft || !testGroupRight || testGroupLeft === testGroupRight || loading} onClick={() => change({ testGroups: { left: testGroupLeft, right: testGroupRight } })}>Run Welch test</AnimatedButton></div><p>{a.inference.hypothesis ? `${a.inference.hypothesis.groups.join(' vs ')} · ${a.inference.hypothesis.test?.method ?? 'Not enough independent observations in both selected groups.'}` : 'Choose a categorical dimension with at least two groups and a numeric measure.'}</p>{a.inference.hypothesis?.test && <p>t = {fmt(a.inference.hypothesis.test.t)} · p = {fmt(a.inference.hypothesis.test.p)} · df = {fmt(a.inference.hypothesis.test.df)}</p>}</div>}
      {activeTool === 'outliers' && <div className="analysis-tool-result"><h3>Outliers for {a.mapping.metric ?? 'selected measure'}</h3><p>{fmt(a.quality.anomalies.length)} flagged source rows · IQR 1.5× fences · all observations remain in aggregate calculations.</p><div className="table-scroll"><table><thead><tr><th>Source row</th><th>Value</th><th>Z-score</th></tr></thead><tbody>{a.quality.anomalies.map(point => <tr key={point.index}><td>{point.index + 1}</td><td>{fmt(point.value)}</td><td>{fmt(point.z)}</td></tr>)}</tbody></table></div></div>}
      {activeTool === 'waterfall' && <div className="analysis-tool-result"><h3>Category contribution bridge</h3><p>Each category contributes its computed aggregate to the filtered total. Categories are sorted by descending contribution; this is a contribution bridge, not a causal variance decomposition.</p><div className="table-scroll"><table><thead><tr><th>Category</th><th>Contribution</th><th>Cumulative</th></tr></thead><tbody>{a.ranking.slice(0, 30).map(point => <tr key={point.label}><td>{point.label}</td><td>{fmt(point.value)}</td><td>{fmt(point.cumulative)}{point.cumulative === null ? '' : '%'}</td></tr>)}</tbody></table></div></div>}
      <div className="analysis-cohort-form">
        <p>Optional cohort retention needs an entity key and two timestamp fields. Results aggregate distinct entities; raw identifiers are not returned.</p>
        <div className="analysis-filters">
          <label>Entity<select value={cohortEntity} onChange={event => setCohortDraft(current => ({ ...current, entity: event.target.value }))}><option value="">Choose entity key</option>{entityFields.map(field => <option key={field.name} value={field.name}>{field.name}</option>)}</select></label>
          <label>Cohort date<select value={cohortDate} onChange={event => setCohortDraft(current => ({ ...current, cohortDate: event.target.value }))}><option value="">Choose cohort date</option>{timestampFields.map(field => <option key={field.name} value={field.name}>{field.name}</option>)}</select></label>
          <label>Activity date<select value={activityDate} onChange={event => setCohortDraft(current => ({ ...current, activityDate: event.target.value }))}><option value="">Choose activity date</option>{timestampFields.filter(field => field.name !== cohortDate).map(field => <option key={field.name} value={field.name}>{field.name}</option>)}</select></label>
        </div>
        <AnimatedButton variant="secondary" icon={BarChart3} disabled={!cohortEntity || !cohortDate || !activityDate || cohortDate === activityDate || loading} onClick={() => change({ cohort: { entity: cohortEntity, cohortDate, activityDate } })}>Calculate cohort retention</AnimatedButton>
      </div>
      {options.cohort && <div className="analysis-tool-result"><h3>Cohort retention by month</h3>{a.cohortRetention.length ? <div className="table-scroll"><table><thead><tr><th>Cohort</th><th>Entities</th>{Array.from({ length: 12 }, (_, period) => <th key={period}>M{period}</th>)}</tr></thead><tbody>{a.cohortRetention.map(cohort => <tr key={cohort.cohort}><th>{cohort.cohort}</th><td>{fmt(cohort.size)}</td>{cohort.periods.map(period => <td key={period.period} title={`${period.active} active of ${cohort.size}`} style={{ background: `color-mix(in srgb, ${colors[0]} ${Math.max(0, Math.min(100, period.retention))}%, var(--paper))` }}>{fmt(period.retention)}%</td>)}</tr>)}</tbody></table></div> : <p>No rows have complete entity, cohort-date, and activity-date values under the current filters.</p>}</div>}
    </Panel>}
    {pinned.length > 0 && showFinalReport && <section className="analysis-final-report" aria-label="Pinned final report"><div className="analysis-heading"><div><p className="overline">FINAL REPORT</p><h2>Pinned analysis</h2><p>Charts are snapshots from this dataset session and are included in JSON and CSV exports.</p></div></div><div className="analysis-grid">{pinned.map(widget => <Panel key={widget.id} title={widget.title}><CustomVisualization chart={widget.chart} /><AnimatedButton variant="danger" icon={Trash2} onClick={() => setPinned(current => current.filter(item => item.id !== widget.id))}>Remove</AnimatedButton></Panel>)}</div></section>}
    <div className="analysis-actions">{Object.entries(options.filters ?? {}).map(([key, value]) => <AnimatedButton variant="secondary" icon={BarChart3} key={key} onClick={() => { const filters = { ...options.filters }; delete filters[key]; change({ filters }); }}>{key}: {value} ×</AnimatedButton>)}<span role="status">{loading ? 'Recalculating…' : `${a.recommendations.length} applicable analytical views`}</span></div>
    {error && <p role="alert">{error} <AnimatedButton variant="secondary" icon={RotateCcw} onClick={() => setRetry(n => n + 1)}>Retry</AnimatedButton></p>}
    {mode !== 'analyst' && <Panel title="Signal-ranked recommendations" note="Deterministic scores rank available views from the filtered data; no LLM computes statistics."><ol className="analysis-recommendations">{a.recommendationDetails.slice(0, 5).map(item => { const visual = recommendedVisual(item.kind); return <li key={item.kind}><b>{item.kind.replace(/-/g, ' ')}</b><span>{fmt(item.score * 100)}% signal score</span><p>{item.rationale}</p>{visual && <AnimatedButton variant="secondary" icon={Pin} aria-pressed={isPinned(visual.chart)} onClick={() => togglePin(visual.title, visual.chart)}>{isPinned(visual.chart) ? 'Remove from Final Report' : 'Pin to Final Report'}</AnimatedButton>}</li>; })}</ol>{!a.recommendationDetails.length && <p>No eligible signals were detected for this dataset and mapping.</p>}</Panel>}
    <div className="analysis-results" inert={loading || !!error}>
    <div className="analysis-kpis">
      <Panel title={a.mapping.metric ? `Total ${a.mapping.metric}` : 'Records'} why={a.mapping.metric ? `Deterministic sum over ${a.stats.count} valid numeric observations.` : `Count of ${a.rowCount} filtered source rows.`}><strong>{fmt(a.kpi.actual)}</strong>{a.trend.length > 1 && <div className="analysis-spark"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={a.trend}><Line dataKey="value" stroke={colors[0]} dot={false} isAnimationActive="auto" animationDuration={360} /></ComposedChart></ResponsiveContainer></div>}</Panel>
      <Panel title="Latest month vs prior" why="Difference and percentage change compare calendar-month sums; missing months are zero buckets."><strong>{fmt(a.kpi.deltaPct)}{a.kpi.deltaPct !== null ? '%' : ''}</strong><p>Absolute change {fmt(a.kpi.delta)} · Calendar-month sums</p></Panel>
      <Panel title="Target variance" why={a.kpi.target === null ? 'No target is assumed; the result appears only after an analyst enters a target.' : 'Variance is the calculated actual total minus the explicitly entered target.'}><strong>{fmt(a.kpi.variance)}</strong>{a.kpi.target !== null ? <><progress max={a.kpi.target} value={Math.max(0, a.kpi.actual)} aria-label="Actual against target" /><p>Actual {fmt(a.kpi.actual)} / target {fmt(a.kpi.target)}</p></> : <p>Enter an explicit target above.</p>}</Panel>
      <Panel title="Quality alerts" why="Outliers use 1.5×IQR fences; duplicate rows are exact full-row matches."><strong>{fmt(a.stats.outliers)} IQR outliers</strong><p>{a.quality.duplicates} duplicate rows · {a.trend.length ? `Latest period ${a.trend.at(-1)?.label}` : 'No temporal field'}</p></Panel>
    </div>
    {a.rowCount === 0 && <p role="status">No rows match these filters. Reset filters to explore the source.</p>}
    {mode !== 'analyst' && <div className="analysis-grid">
      {a.trend.length > 0 && <Panel title="Trend & six-month outlook" why={why('trend')} note={a.dictionary.forecast}><label className="analysis-scenario">Scenario adjustment {options.scenario ?? 0}%<input type="range" min="-100" max="200" step="5" value={options.scenario ?? 0} onChange={e => change({ scenario: Number(e.target.value) })} /></label><Chart><ComposedChart data={[...a.trend, ...a.forecast.map(p => ({ ...p, value: null, projected: p.value, interval: [p.low95, p.high95] }))]}><CartesianGrid stroke="var(--line)" /><XAxis dataKey="label" minTickGap={40} /><YAxis width={65} tickFormatter={fmt} /><Tooltip contentStyle={tooltip} /><Area dataKey="interval" name="Approx. 95% prediction interval" fill={analysisPaint(1)} fillOpacity={.18} stroke="none" isAnimationActive="auto" animationDuration={360} /><Line dataKey="value" name="Observed sum" stroke={colors[0]} dot={false} isAnimationActive="auto" animationDuration={360} /><Line dataKey="projected" stroke={colors[1]} strokeDasharray="5 4" isAnimationActive="auto" animationDuration={360} /><Line dataKey="scenario" stroke={colors[2]} dot={false} isAnimationActive="auto" animationDuration={360} /></ComposedChart></Chart></Panel>}
      {a.ranking.length > 0 && <Panel title="Comparison & ranking" why={why('ranking')} note="Select a category below to cross-filter every analytical view. Chart shows at most 20 categories."><div className="analysis-actions"><label>Order<select value={sort} onChange={e => setSort(e.target.value)}><option value="desc">Descending</option><option value="asc">Ascending</option><option value="alpha">Alphabetical</option></select></label><label>Display<select value={chartMode} onChange={e => setChartMode(e.target.value)}><option value="bar">Bars</option><option value="lollipop">Dots</option><option value="pareto">Pareto</option></select></label></div><Chart><ComposedChart data={(chartMode === 'pareto' ? a.ranking : ranking).slice(0, 20)}><CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="label" tick={false} /><YAxis width={65} tickFormatter={fmt} /><Tooltip contentStyle={tooltip} />{chartMode === 'lollipop' ? <Line dataKey="value" stroke="none" dot={{ r: 5, fill: colors[0] }} isAnimationActive="auto" animationDuration={360} /> : <Bar dataKey="value" fill={analysisPaint(0)} isAnimationActive="auto" animationDuration={360} />}{chartMode === 'pareto' && <><YAxis yAxisId="pct" orientation="right" domain={[0, 100]} /><Line yAxisId="pct" dataKey="cumulative" stroke={colors[2]} isAnimationActive="auto" animationDuration={360} /><ReferenceLine yAxisId="pct" y={80} stroke={colors[2]} strokeDasharray="3 3" /></>}</ComposedChart></Chart><div className="analysis-chips">{ranking.slice(0, 20).map(p => <button key={p.label} title={`${p.label}: ${fmt(p.value)}`} onClick={() => filterCategory(p.label)}>{p.label} · {fmt(p.value)}</button>)}</div>{a.rankingTruncated && <p>Ranking limited to the top 200 categories.</p>}</Panel>}
      {a.histogram.length > 0 && <Panel title="Distribution & outliers" why={why('distribution')} note={`Mean ${fmt(a.stats.mean)} · Median ${fmt(a.stats.median)} · Q1 ${fmt(a.stats.p25)} · Q3 ${fmt(a.stats.p75)}`}><label>Histogram bins<input type="number" min="2" max="60" value={options.bins ?? 12} onChange={e => { const bins = Number(e.target.value); if (Number.isInteger(bins) && bins >= 2 && bins <= 60) change({ bins }); }} /></label><Chart><ComposedChart data={a.histogram}><XAxis dataKey="label" minTickGap={55} /><YAxis allowDecimals={false} /><Tooltip contentStyle={tooltip} /><Bar dataKey="count" fill={analysisPaint(1)} isAnimationActive="auto" animationDuration={360} /></ComposedChart></Chart></Panel>}
      {a.composition.length > 0 && <Panel title="Part-to-whole composition" why={why('composition')} note="Five largest categories plus Other. Negative measures disable composition."><Chart><PieChart><Pie data={a.composition} dataKey="value" nameKey="label" innerRadius="50%" outerRadius="85%" isAnimationActive="auto" animationDuration={360}>{a.composition.map((p, i) => <Cell key={p.label} fill={analysisPaint(i)} />)}</Pie><Tooltip contentStyle={tooltip} /></PieChart></Chart><div className="analysis-chips">{a.composition.map((p, i) => <span key={p.label} style={{ borderColor: colors[i % colors.length] }}>{p.label}: {fmt(p.value)}</span>)}</div><Chart><Treemap data={a.composition.map(p => ({ name: p.label, size: p.value }))} dataKey="size" fill={colors[0]} stroke="var(--paper)" isAnimationActive="auto" animationDuration={360}><Tooltip contentStyle={tooltip} /></Treemap></Chart></Panel>}
      {a.scatter.length > 0 && <Panel title="Relationship & quadrant matrix" why={why('relationship')} note={`${a.mapping.metric} × ${a.mapping.second} · Pearson r ${fmt(a.relation?.pearson)} · Up to 2,000 points; statistics use all pairs.`}><Chart><ScatterChart><CartesianGrid stroke="var(--line)" /><XAxis type="number" dataKey="x" name={a.mapping.metric ?? 'X'} tickFormatter={fmt} /><YAxis type="number" dataKey="y" name={a.mapping.second ?? 'Y'} tickFormatter={fmt} /><Tooltip contentStyle={tooltip} /><ReferenceLine x={a.stats.median ?? 0} stroke={colors[2]} /><Scatter data={a.scatter} fill={analysisPaint(1)} isAnimationActive="auto" animationDuration={360} />{a.relation && <ReferenceLine segment={[{ x: Math.min(...a.scatter.map(p => p.x)), y: a.relation.intercept + a.relation.slope * Math.min(...a.scatter.map(p => p.x)) }, { x: Math.max(...a.scatter.map(p => p.x)), y: a.relation.intercept + a.relation.slope * Math.max(...a.scatter.map(p => p.x)) }]} stroke={colors[2]} />}</ScatterChart></Chart></Panel>}
      {a.matrix.length > 1 && <Panel title="Correlation matrix" why={why('correlation')} note="Pairwise complete observations; blank cells indicate insufficient data or constant series."><label>Coefficient<select value={correlation} onChange={e => setCorrelation(e.target.value as 'pearson' | 'spearman')}><option value="pearson">Pearson</option><option value="spearman">Spearman</option></select></label><div className="table-scroll"><table><thead><tr><th>Measure</th>{a.matrix.map(row => <th key={row.name}>{row.name}</th>)}</tr></thead><tbody>{a.matrix.map(row => <tr key={row.name}><th>{row.name}</th>{row.values.map(cell => <td key={cell.name} title={`${row.name} / ${cell.name}; n=${cell.count}`} style={{ background: cell[correlation] === null ? undefined : `color-mix(in srgb, ${cell[correlation]! < 0 ? colors[4] : colors[0]} ${Math.abs(cell[correlation]!) * 60}%, var(--paper))` }}>{fmt(cell[correlation])}</td>)}</tr>)}</tbody></table></div></Panel>}
      {a.geo.length > 0 && <Panel title="Coordinate bubble map" why={why('geospatial')} note="Equirectangular coordinate projection; up to 2,000 valid locations. No external map service."><svg viewBox="0 0 720 360" role="img" aria-label="Longitude and latitude bubble map"><rect width="720" height="360" fill="var(--canvas)" />{[-60, -30, 0, 30, 60].map(lat => <line key={lat} x1="0" y1={(90 - lat) * 2} x2="720" y2={(90 - lat) * 2} stroke="var(--line)" />)}{a.geo.map(p => <circle key={p.index} cx={(p.lon + 180) * 2} cy={(90 - p.lat) * 2} r={Math.max(2, Math.min(14, Math.sqrt(Math.abs(p.value ?? 1))))} fill={analysisPaint(0)} opacity=".5"><title>{p.lat}, {p.lon}: {fmt(p.value)} · source row {p.index + 1}</title></circle>)}</svg></Panel>}
      {a.text.terms.length > 0 && <Panel title="Text themes & sentiment" why={why('text')} note={a.dictionary.sentiment}><AnimatedButton variant="secondary" icon={BarChart3} aria-pressed={wordCloud} onClick={() => setWordCloud(v => !v)}>{wordCloud ? 'Show term bars' : 'Show word cloud'}</AnimatedButton>{wordCloud ? <div className="analysis-cloud">{a.text.terms.map(p => <span key={p.label} style={{ fontSize: `${12 + 25 * p.value / a.text.terms[0].value}px` }} title={`${p.value} occurrences`}>{p.label}</span>)}</div> : <Chart><ComposedChart data={a.text.terms.slice(0, 12)}><XAxis dataKey="label" minTickGap={20} /><YAxis /><Tooltip contentStyle={tooltip} /><Bar dataKey="value" fill={analysisPaint(0)} isAnimationActive="auto" animationDuration={360} /></ComposedChart></Chart>}<p>{Object.entries(a.text.sentiment).map(([label, count]) => `${label}: ${count}`).join(' · ')}</p></Panel>}
    </div>}
    {mode !== 'analyst' && <AdvancedViews a={a} stackMode={stackMode} setStackMode={setStackMode} distributionMode={distributionMode} setDistributionMode={setDistributionMode} />}
    <details><summary>Metric dictionary & inferred schema</summary><dl>{Object.entries(a.dictionary).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl><div className="table-scroll"><table><thead><tr><th>Field</th><th>Semantic type</th><th>Missing (source %)</th></tr></thead><tbody>{a.schema.map(c => <tr key={c.name}><td>{c.name}</td><td>{c.semantic}</td><td>{fmt(c.missing)}</td></tr>)}</tbody></table></div></details>
    <details><summary>Descriptive statistics & quality audit</summary><div className="analysis-chips">{Object.entries(a.stats).map(([key, value]) => <span key={key}>{key}: {fmt(value)}</span>)}</div><p>Missing cells in filtered rows: {a.quality.missing.filter(c => c.count).map(c => `${c.name}: ${c.count}`).join(' · ') || 'None'}</p><div className="table-scroll"><table><thead><tr><th>Source row</th><th>IQR outlier value</th><th>Z-score</th></tr></thead><tbody>{a.quality.anomalies.map(p => <tr key={p.index}><td>{p.index + 1}</td><td>{fmt(p.value)}</td><td>{fmt(p.z)}</td></tr>)}</tbody></table></div><p>Outlier log capped at 100 rows. Outliers are retained in all calculations.</p></details>
    <AnimatedButton variant="secondary" icon={FolderOpen} aria-expanded={evidence} onClick={() => setEvidence(v => !v)}>{evidence ? 'Hide' : 'Show'} source evidence</AnimatedButton>
    {evidence && <div className="analysis-evidence"><h3>Filtered source records</h3><p>{a.evidenceTruncated ? 'First 100 matching rows; source row numbers preserve lineage.' : 'All matching rows.'}</p><div className="table-scroll"><table><thead><tr><th>Source row</th>{a.schema.map(c => <th key={c.name}>{c.name}</th>)}</tr></thead><tbody>{a.evidence.map(p => <tr key={p.index}><td>{p.index + 1}</td>{a.schema.map(c => <td key={c.name}>{String(p.row[c.name] ?? '—')}</td>)}</tr>)}</tbody></table></div></div>}
    <p className="analysis-footnote">Lineage: dataset {a.dataset.id} · Imported {a.dataset.created_at} · Server-computed snapshot. JSON includes mappings, filters, definitions, and bounded evidence. CSV contains computed statistics, ranking, and monthly sums. Print dialog supports saving PDF.</p>
    </div>
  </section>;
}

function AdvancedViews({ a, stackMode, setStackMode, distributionMode, setDistributionMode }: {
  a: Analysis;
  stackMode: string;
  setStackMode: React.Dispatch<React.SetStateAction<string>>;
  distributionMode: string;
  setDistributionMode: React.Dispatch<React.SetStateAction<string>>;
}) {
  const categories = a.stacked[0]?.values.map(point => point.category) ?? [];
  const stackedData = a.stacked.map(period => ({ label: period.label, ...Object.fromEntries(period.values.map(point => [point.category, point.value])) }));
  const densityData = a.distributions[0]?.density.map((point, index) => ({
    x: point.x,
    ...Object.fromEntries(a.distributions.map(distribution => [distribution.label, distribution.density[index]?.density ?? 0])),
  })) ?? [];
  return <section className="analysis-advanced" aria-label="Advanced analytical views">
    <h2>Advanced diagnostics</h2>
    <div className="analysis-grid">
      {a.decomposition.length > 0 && <Panel title="Trend and seasonal components" why={`${a.decomposition.length} monthly observations; additive seasonal components are calculated only when at least 24 months are available.`}><Chart><ComposedChart data={a.decomposition}><CartesianGrid stroke="var(--line)" /><XAxis dataKey="label" minTickGap={40} /><YAxis tickFormatter={fmt} /><Tooltip contentStyle={tooltip} /><Line dataKey="trend" name="Trend" stroke={colors[0]} dot={false} isAnimationActive="auto" animationDuration={360} /><Line dataKey="seasonal" name="Seasonal" stroke={colors[1]} dot={false} isAnimationActive="auto" animationDuration={360} /><Line dataKey="residual" name="Residual" stroke={colors[2]} dot={false} isAnimationActive="auto" animationDuration={360} /></ComposedChart></Chart></Panel>}
      {a.stacked.length > 0 && categories.length > 0 && <Panel title="Category mix over time" why={`${categories.length} leading categories are compared across ${a.stacked.length} months; remaining categories are omitted from this stacked view.`}><label>Series style<select value={stackMode} onChange={event => setStackMode(event.target.value)}><option value="stack">Stacked area</option><option value="line">Lines</option></select></label><Chart><ComposedChart data={stackedData}><CartesianGrid stroke="var(--line)" /><XAxis dataKey="label" minTickGap={40} /><YAxis tickFormatter={fmt} /><Tooltip contentStyle={tooltip} />{categories.map((category, index) => stackMode === 'stack' ? <Area key={category} dataKey={category} stackId="categories" stroke={colors[index % colors.length]} fill={analysisPaint(index)} fillOpacity={.35} isAnimationActive="auto" animationDuration={360} /> : <Line key={category} dataKey={category} stroke={colors[index % colors.length]} dot={false} isAnimationActive="auto" animationDuration={360} />)}</ComposedChart></Chart></Panel>}
      {a.shifts.length > 0 && <Panel title="Latest category shifts" why={`Changes compare the latest two calendar months for ${a.shifts.length} leading categories; missing months are treated as zero activity.`}><Chart><ComposedChart data={a.shifts}><CartesianGrid stroke="var(--line)" /><XAxis dataKey="label" tick={false} /><YAxis tickFormatter={fmt} /><Tooltip contentStyle={tooltip} /><ReferenceLine y={0} stroke="var(--muted)" /><Bar dataKey="delta" fill={analysisPaint(1)} isAnimationActive="auto" animationDuration={360} /></ComposedChart></Chart></Panel>}
      {a.distributions.length > 0 && <Panel title="Grouped distribution diagnostics" why={`${a.distributions.length} highest-volume groups are shown with deterministic quantiles and kernel-density estimates.`}><label>Distribution view<select value={distributionMode} onChange={event => setDistributionMode(event.target.value)}><option value="box">Quantiles</option><option value="density">Density curves</option></select></label>{distributionMode === 'box' ? <div className="table-scroll"><table><thead><tr><th>Group</th><th>Whisker low</th><th>Q1</th><th>Median</th><th>Q3</th><th>Whisker high</th><th>Outliers</th></tr></thead><tbody>{a.distributions.map(group => <tr key={group.label}><th>{group.label}</th><td>{fmt(group.whiskerLow)}</td><td>{fmt(group.p25)}</td><td>{fmt(group.median)}</td><td>{fmt(group.p75)}</td><td>{fmt(group.whiskerHigh)}</td><td>{fmt(group.outliers)}</td></tr>)}</tbody></table></div> : <Chart><ComposedChart data={densityData}><CartesianGrid stroke="var(--line)" /><XAxis dataKey="x" tickFormatter={fmt} /><YAxis /><Tooltip contentStyle={tooltip} />{a.distributions.map((group, index) => <Line key={group.label} dataKey={group.label} name={group.label} stroke={colors[index % colors.length]} dot={false} isAnimationActive="auto" animationDuration={360} />)}</ComposedChart></Chart>}</Panel>}
      {a.matrixCells.length > 0 && <Panel title="Segment cross-tabulation" why={a.inference.contingency ? `${a.matrixCells.length} group combinations are shown; chi-square p = ${fmt(a.inference.contingency.p)}${a.inference.contingency.sparse ? ', with expected cells below 5' : ''}.` : 'The selected dimensions do not provide a valid two-way contingency table.'}><div className="table-scroll"><table><thead><tr><th>Category</th><th>Segment</th><th>Aggregate</th><th>Rows</th></tr></thead><tbody>{a.matrixCells.slice(0, 100).map(cell => <tr key={`${cell.category}:${cell.segment}`}><th>{cell.category}</th><td>{cell.segment}</td><td>{fmt(cell.value)}</td><td>{fmt(cell.count)}</td></tr>)}</tbody></table></div></Panel>}
    </div>
  </section>;
}

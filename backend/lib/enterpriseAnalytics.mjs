import { parseNumeric, profileRows } from './analytics.mjs';
import { chiSquare, meanConfidence, welchTest } from './statisticalTests.mjs';

const present = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
export function quantile(sorted, p) {
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * p;
  const lo = Math.floor(index);
  return sorted[lo] + (sorted[Math.ceil(index)] - sorted[lo]) * (index - lo);
}
function aggregate(values, aggregation) {
  if (aggregation === 'COUNT') return values.length;
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  if (aggregation === 'MEDIAN') return quantile(sorted, .5);
  if (aggregation === 'P90') return quantile(sorted, .9);
  const total = sum(values);
  return aggregation === 'AVG' ? total / values.length : total;
}
export function describe(values) {
  const xs = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!xs.length) return { count: 0, sum: 0, mean: null, median: null, std: null, min: null, max: null, p25: null, p75: null, p90: null, p99: null, outliers: 0 };
  const mean = sum(xs) / xs.length;
  const p25 = quantile(xs, .25), p75 = quantile(xs, .75);
  return { count: xs.length, sum: sum(xs), mean, median: quantile(xs, .5), std: xs.length > 1 ? Math.sqrt(sum(xs.map(x => (x - mean) ** 2)) / (xs.length - 1)) : null,
    min: xs[0], max: xs.at(-1), p25, p75, p90: quantile(xs, .9), p99: quantile(xs, .99),
    outliers: xs.filter(x => x < p25 - 1.5 * (p75 - p25) || x > p75 + 1.5 * (p75 - p25)).length };
}
export function regression(pairs) {
  if (pairs.length < 3) return null;
  const mx = sum(pairs.map(p => p[0])) / pairs.length, my = sum(pairs.map(p => p[1])) / pairs.length;
  const xx = sum(pairs.map(([x]) => (x - mx) ** 2));
  const yy = sum(pairs.map(([, y]) => (y - my) ** 2));
  const xy = sum(pairs.map(([x, y]) => (x - mx) * (y - my)));
  if (!xx) return null;
  const slope = xy / xx, intercept = my - slope * mx;
  return { slope, intercept, pearson: yy ? xy / Math.sqrt(xx * yy) : null,
    residualStd: Math.sqrt(sum(pairs.map(([x, y]) => (y - intercept - slope * x) ** 2)) / (pairs.length - 2)), meanX: mx, xx, n: pairs.length };
}
function ranks(xs) {
  const sorted = xs.map((value, i) => ({ value, i })).sort((a, b) => a.value - b.value);
  const result = [];
  for (let i = 0; i < sorted.length;) {
    let j = i + 1;
    while (j < sorted.length && sorted[j].value === sorted[i].value) j++;
    for (let k = i; k < j; k++) result[sorted[k].i] = (i + j - 1) / 2 + 1;
    i = j;
  }
  return result;
}
export function inferSchema(columns, rows, profile = profileRows(columns, rows)) {
  return profile.columns.map(c => {
    let semantic = c.type === 'number' ? 'numeric_continuous' : c.distinct_count <= 30 ? 'categorical_low_card' : 'categorical_high_card';
    // Names alone never convert a numeric measure into an identifier.
    if (c.type_override && c.semantic_type === 'categorical') semantic = c.distinct_count <= 30 ? 'categorical_low_card' : 'categorical_high_card';
    else if (c.type_override && c.semantic_type === 'identifier') semantic = 'id_key';
    else if (c.type_override && c.semantic_type === 'temporal') semantic = 'timestamp';
    else if (c.type_override && c.semantic_type === 'text') semantic = 'unstructured_text';
    else if (c.type_override && c.semantic_type === 'geospatial') semantic = c.subtype === 'coordinate' ? 'geo_lat_lon' : 'geo_region';
    else if (c.type_override && c.semantic_type === 'numerical') semantic = 'numeric_continuous';
    else if (/(^id$|_id$|uuid|guid|(^|_)key$)/i.test(c.name)) semantic = 'id_key';
    else if (c.type === 'date') semantic = 'timestamp';
    else if (c.semantic_type === 'text') semantic = 'unstructured_text';
    else if (c.semantic_type === 'geospatial') semantic = c.subtype === 'coordinate' ? 'geo_lat_lon' : 'geo_region';
    else if (c.type === 'number' && /revenue|sales|amount|price|cost|profit|budget|target/i.test(c.name)) semantic = 'numeric_currency';
    return { name: c.name, semantic, missing: c.null_pct, distinct: c.distinct_count };
  });
}
function invalid(message) { throw { status: 400, code: 'INVALID_ANALYSIS', message }; }

/** All row-level calculations stay on the authorized server path. No model math. */
export function analyzeDataset(dataset, options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) invalid('Analysis options must be an object.');
  const schema = inferSchema(dataset.columns, dataset.rows, dataset.profile);
  const numeric = schema.filter(c => c.semantic.startsWith('numeric_'));
  const dims = schema.filter(c => ['categorical_low_card', 'categorical_high_card', 'geo_region'].includes(c.semantic));
  const filterOptions = Object.fromEntries(dims.filter(c => c.distinct <= 200).slice(0, 20).map(c => [
    c.name,
    [...new Set(dataset.rows.map(row => String(row[c.name] ?? '(missing)')))].sort((a, b) => a.localeCompare(b)).slice(0, 100),
  ]));
  const select = (name, candidates, fallback) => {
    if (name !== undefined && name !== '' && (typeof name !== 'string' || !candidates.some(c => c.name === name))) invalid('Invalid field mapping.');
    return name || fallback || null;
  };
  const metric = select(options.metric, numeric, numeric[0]?.name);
  const dimension = select(options.dimension, dims, dims[0]?.name);
  const date = select(options.date, schema.filter(c => c.semantic === 'timestamp'), schema.find(c => c.semantic === 'timestamp')?.name);
  const second = select(options.second, numeric, numeric.find(c => c.name !== metric)?.name);
  const segment = select(options.segment, dims, dims.find(c => c.name !== dimension)?.name);
  const bins = options.bins ?? 12;
  if (!Number.isInteger(bins) || bins < 2 || bins > 60) invalid('Bins must be an integer from 2 to 60.');
  const scenario = options.scenario ?? 0;
  if (!Number.isFinite(scenario) || scenario < -100 || scenario > 200) invalid('Scenario must be between -100 and 200 percent.');
  const target = options.target ?? null;
  if (target !== null && (!Number.isFinite(target) || target <= 0)) invalid('Target must be a positive finite number.');
  const builder = options.builder ?? null;
  if (builder !== null) {
    if (!builder || typeof builder !== 'object' || Array.isArray(builder)) invalid('Chart configuration must be an object.');
    const chartTypes = ['bar', 'line', 'area', 'pie', 'scatter'];
    const aggregations = ['SUM', 'AVG', 'MEDIAN', 'COUNT', 'P90', 'YOY_PCT'];
    if (!chartTypes.includes(builder.type) || !aggregations.includes(builder.aggregation)) invalid('Invalid chart type or aggregation.');
    if (typeof builder.x !== 'string' || !schema.some(c => c.name === builder.x && c.semantic !== 'unstructured_text')) invalid('Invalid chart X field.');
    if (builder.y !== null && builder.y !== undefined && builder.y !== '' && !numeric.some(c => c.name === builder.y)) invalid('Invalid chart Y measure.');
    if (builder.aggregation !== 'COUNT' && !numeric.some(c => c.name === builder.y)) invalid('This aggregation requires a numeric Y measure.');
    if (builder.aggregation === 'YOY_PCT' && schema.find(c => c.name === builder.x)?.semantic !== 'timestamp') invalid('Year-over-year aggregation requires a timestamp X field.');
    if (builder.type === 'scatter' && (!numeric.some(c => c.name === builder.x) || !numeric.some(c => c.name === builder.y))) invalid('Scatter charts require numeric X and Y fields.');
  }
  const cohort = options.cohort ?? null;
  if (cohort !== null) {
    if (!cohort || typeof cohort !== 'object' || Array.isArray(cohort)) invalid('Cohort configuration must be an object.');
    const dates = schema.filter(c => c.semantic === 'timestamp');
    if (!schema.some(c => c.name === cohort.entity && ['id_key', 'categorical_high_card'].includes(c.semantic))
      || !dates.some(c => c.name === cohort.cohortDate)
      || !dates.some(c => c.name === cohort.activityDate)
      || cohort.cohortDate === cohort.activityDate) invalid('Cohort retention requires an entity key and two distinct timestamp fields.');
  }
  const filters = options.filters ?? {};
  if (!filters || typeof filters !== 'object' || Array.isArray(filters) || Object.keys(filters).length > 10) invalid('Invalid dimension filters.');
  for (const [key, value] of Object.entries(filters)) {
    if (!dims.some(c => c.name === key) || typeof value !== 'string' || value.length > 2000) invalid('Invalid dimension filter.');
  }
  const testGroupOptions = options.testGroups ?? null;
  if (testGroupOptions !== null && (!testGroupOptions || typeof testGroupOptions !== 'object' || Array.isArray(testGroupOptions)
    || typeof testGroupOptions.left !== 'string' || typeof testGroupOptions.right !== 'string'
    || !testGroupOptions.left || !testGroupOptions.right || testGroupOptions.left === testGroupOptions.right
    || testGroupOptions.left.length > 2000 || testGroupOptions.right.length > 2000)) invalid('A/B test groups must be two distinct category values.');
  for (const key of ['start', 'end']) if (options[key] && (typeof options[key] !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(options[key]) || !Number.isFinite(Date.parse(options[key])))) invalid('Dates must use YYYY-MM-DD.');
  if (options.start && options.end && options.start > options.end) invalid('Start date must precede end date.');
  if ((options.start || options.end) && !date) invalid('Date filters require a timestamp mapping.');
  const rows = dataset.rows.map((row, index) => ({ row, index })).filter(({ row }) => {
    if (!Object.entries(filters).every(([key, value]) => String(row[key] ?? '(missing)') === value)) return false;
    if (!options.start && !options.end) return true;
    const t = Date.parse(row[date]);
    return Number.isFinite(t) && (!options.start || t >= Date.parse(options.start)) && (!options.end || t < Date.parse(options.end) + 86400000);
  });
  const values = metric ? rows.map(({ row }) => parseNumeric(row[metric])).filter(v => v !== null) : [];
  const stats = describe(values);
  const grouped = new Map();
  if (dimension) for (const { row } of rows) {
    const value = metric ? parseNumeric(row[metric]) : null;
    if (value === null) continue;
    const key = String(row[dimension] ?? '(missing)');
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(value);
  }
  const distributions = [...grouped].sort((a, b) => b[1].length - a[1].length).slice(0, 12).map(([label, xs]) => {
    const summary = describe(xs), iqr = summary.p75 - summary.p25;
    const inside = xs.filter(x => x >= summary.p25 - 1.5 * iqr && x <= summary.p75 + 1.5 * iqr);
    const sample = xs.filter((_, i) => i % Math.max(1, Math.ceil(xs.length / 2048)) === 0);
    const bandwidth = Math.max((summary.std ?? 0) * 1.06 * xs.length ** -.2, (summary.max - summary.min) / 100, Math.abs(summary.mean) * .001, 1e-6);
    const density = Array.from({ length: 50 }, (_, i) => {
      const x = summary.min - 2 * bandwidth + (summary.max - summary.min + 4 * bandwidth) * i / 49;
      return { x, density: sum(sample.map(v => Math.exp(-.5 * ((x - v) / bandwidth) ** 2))) / (sample.length * bandwidth * Math.sqrt(2 * Math.PI)) };
    });
    return { label, ...summary, whiskerLow: inside.reduce((a, b) => Math.min(a, b), Infinity), whiskerHigh: inside.reduce((a, b) => Math.max(a, b), -Infinity), density, rug: sample.slice(0, 200) };
  });
  const testGroups = testGroupOptions
    ? [testGroupOptions.left, testGroupOptions.right].map(label => [label, grouped.get(label)]).filter((entry) => entry[1])
    : [...grouped].sort((a, b) => b[1].length - a[1].length).slice(0, 2);
  const hypothesis = testGroups.length === 2 ? { groups: testGroups.map(g => g[0]), test: welchTest(testGroups[0][1], testGroups[1][1]) } : null;
  const byCategory = new Map(), byMonth = new Map();
  for (const { row } of rows) {
    const v = metric ? parseNumeric(row[metric]) : 1;
    if (v === null) continue;
    if (dimension) {
      const label = String(row[dimension] ?? '(missing)');
      const item = byCategory.get(label) ?? { label, value: 0, count: 0 };
      item.value += v; item.count++; byCategory.set(label, item);
    }
    if (date && present(row[date]) && Number.isFinite(Date.parse(row[date]))) {
      const time = Date.parse(row[date]);
      const label = new Date(time).toISOString().slice(0, 7);
      const item = byMonth.get(label) ?? { label, value: 0, open: v, high: v, low: v, close: v, firstTime: time, lastTime: time, count: 0 };
      if (time < item.firstTime) { item.open = v; item.firstTime = time; }
      if (time >= item.lastTime) { item.close = v; item.lastTime = time; }
      item.value += v; item.high = Math.max(item.high, v); item.low = Math.min(item.low, v); item.count++;
      byMonth.set(label, item);
    }
  }
  const ranking = [...byCategory.values()].sort((a, b) => b.value - a.value);
  let cumulative = 0;
  const total = sum(ranking.map(d => d.value));
  const compositionAllowed = ranking.every(d => d.value >= 0) && total > 0;
  ranking.forEach(d => { cumulative += d.value; d.cumulative = compositionAllowed ? cumulative / total * 100 : null; });
  const composition = compositionAllowed ? ranking.slice(0, 5).map(d => ({ ...d })) : [];
  if (compositionAllowed && ranking.length > 5) composition.push({ label: 'Other (remaining categories)', value: sum(ranking.slice(5).map(d => d.value)), count: sum(ranking.slice(5).map(d => d.count)) });
  // Monthly gaps are explicit zero buckets; forecasting never compresses elapsed time.
  const observed = [...byMonth.keys()].sort();
  const trend = [];
  if (observed.length) {
    const cursor = new Date(`${observed[0]}-01T00:00:00Z`), end = new Date(`${observed.at(-1)}-01T00:00:00Z`);
    if ((end.getUTCFullYear() - cursor.getUTCFullYear()) * 12 + end.getUTCMonth() - cursor.getUTCMonth() > 1200) invalid('Time series is limited to 100 years.');
    while (cursor <= end) {
      const label = cursor.toISOString().slice(0, 7);
      trend.push(byMonth.get(label) ?? { label, value: 0, count: 0, open: null, close: null, low: null, high: null });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  const fit = regression(trend.map((d, i) => [i, d.value]));
  const decomposition = fit && trend.length >= 24 ? (() => {
    const seasonal = Array.from({ length: 12 }, () => []);
    trend.forEach((p, i) => seasonal[Number(p.label.slice(5)) - 1].push(p.value - fit.intercept - fit.slope * i));
    const means = seasonal.map(xs => sum(xs) / xs.length), center = sum(means) / 12;
    return trend.map((p, i) => { const baseline = fit.intercept + fit.slope * i, season = means[Number(p.label.slice(5)) - 1] - center; return { label: p.label, trend: baseline, seasonal: season, residual: p.value - baseline - season }; });
  })() : [];
  const segmentSeries = new Map();
  const matrixCells = new Map();
  if (dimension) for (const { row } of rows) {
    const category = String(row[dimension] ?? '(missing)'), sub = segment ? String(row[segment] ?? '(missing)') : '';
    const value = metric ? parseNumeric(row[metric]) : 1;
    if (value === null) continue;
    if (segment) { const key = JSON.stringify([category, sub]); const cell = matrixCells.get(key) ?? { category, segment: sub, value: 0, count: 0 }; cell.value += value; cell.count++; matrixCells.set(key, cell); }
    if (date && present(row[date]) && Number.isFinite(Date.parse(row[date]))) {
      const month = new Date(row[date]).toISOString().slice(0, 7), key = JSON.stringify([month, category]);
      segmentSeries.set(key, (segmentSeries.get(key) ?? 0) + value);
    }
  }
  const topCategories = ranking.slice(0, 8).map(p => p.label);
  const stacked = trend.map(p => ({ label: p.label, values: topCategories.map(category => ({ category, value: segmentSeries.get(JSON.stringify([p.label, category])) ?? 0 })) }));
  const shifts = topCategories.map(label => { const first = segmentSeries.get(JSON.stringify([trend.at(-2)?.label, label])) ?? 0, last = segmentSeries.get(JSON.stringify([trend.at(-1)?.label, label])) ?? 0; return { label, previous: first, current: last, delta: last - first }; });
  let contingency = null;
  if (dimension && segment) {
    const cats = [...new Set([...matrixCells.values()].map(c => c.category))], segs = [...new Set([...matrixCells.values()].map(c => c.segment))];
    if (cats.length <= 30 && segs.length <= 30) contingency = chiSquare(cats.map(cat => segs.map(seg => matrixCells.get(JSON.stringify([cat, seg]))?.count ?? 0)));
  }
  const forecast = fit ? Array.from({ length: 6 }, (_, i) => {
    const x = trend.length + i, prediction = fit.intercept + fit.slope * x;
    const error = fit.residualStd * Math.sqrt(1 + 1 / fit.n + (x - fit.meanX) ** 2 / fit.xx);
    const t = new Date(`${trend.at(-1).label}-01T00:00:00Z`); t.setUTCMonth(t.getUTCMonth() + i + 1);
    return { label: t.toISOString().slice(0, 7), value: prediction, scenario: prediction * (1 + scenario / 100), low80: prediction - 1.28155 * error, high80: prediction + 1.28155 * error, low95: prediction - 1.95996 * error, high95: prediction + 1.95996 * error };
  }) : [];
  const histogram = stats.count ? Array.from({ length: stats.min === stats.max ? 1 : bins }, (_, i) => {
    const step = stats.min === stats.max ? 1 : (stats.max - stats.min) / bins;
    const low = stats.min + step * i, high = stats.min === stats.max ? stats.max : i === bins - 1 ? stats.max : low + step;
    return { label: `${low.toPrecision(4)}–${high.toPrecision(4)}`, low, high, count: 0 };
  }) : [];
  for (const v of values) histogram[Math.min(histogram.length - 1, Math.floor((v - stats.min) / ((stats.max - stats.min) / bins || 1)))].count++;
  const pairs = metric && second ? rows.map(({ row, index }) => ({ x: parseNumeric(row[metric]), y: parseNumeric(row[second]), index })).filter(d => d.x !== null && d.y !== null) : [];
  const relation = regression(pairs.map(d => [d.x, d.y]));
  const matrix = numeric.slice(0, 8).map(a => ({ name: a.name, values: numeric.slice(0, 8).map(b => {
    const ps = rows.map(({ row }) => [parseNumeric(row[a.name]), parseNumeric(row[b.name])]).filter(p => p.every(v => v !== null));
    const pr = regression(ps), rx = ranks(ps.map(p => p[0])), ry = ranks(ps.map(p => p[1]));
    return { name: b.name, pearson: pr?.pearson ?? null, spearman: regression(rx.map((x, i) => [x, ry[i]]))?.pearson ?? null, count: ps.length };
  }) }));
  const terms = new Map();
  const textColumns = schema.filter(c => c.semantic === 'unstructured_text');
  const sentiment = { positive: 0, neutral: 0, negative: 0 };
  const stop = new Set('the and for that this with from have was are not but you your our'.split(' '));
  for (const { row } of rows) for (const col of textColumns) {
    if (!present(row[col.name])) continue;
    const words = String(row[col.name]).toLowerCase().match(/[\p{L}]{3,}/gu) ?? [];
    let polarity = 0;
    for (const word of words) {
      if (!stop.has(word)) terms.set(word, (terms.get(word) ?? 0) + 1);
      if (['good', 'great', 'excellent', 'love', 'helpful', 'happy'].includes(word)) polarity++;
      if (['bad', 'poor', 'terrible', 'hate', 'broken', 'angry'].includes(word)) polarity--;
    }
    sentiment[polarity > 0 ? 'positive' : polarity < 0 ? 'negative' : 'neutral']++;
  }
  const seen = new Set(); let duplicates = 0;
  for (const { row } of rows) { const key = JSON.stringify(dataset.columns.map(c => row[c] ?? null)); if (seen.has(key)) duplicates++; seen.add(key); }
  const anomalies = metric ? rows.filter(({ row }) => { const v = parseNumeric(row[metric]); return v !== null && (v < stats.p25 - 1.5 * (stats.p75 - stats.p25) || v > stats.p75 + 1.5 * (stats.p75 - stats.p25)); }).slice(0, 100).map(({ row, index }) => ({ index, value: parseNumeric(row[metric]), z: stats.std ? (parseNumeric(row[metric]) - stats.mean) / stats.std : null })) : [];
  const latest = trend.at(-1)?.value ?? null, previous = trend.at(-2)?.value ?? null;
  const lat = schema.find(c => /^(lat|latitude)$/i.test(c.name)), lon = schema.find(c => /^(lon|lng|longitude)$/i.test(c.name));
  const geo = lat && lon ? rows.map(({ row, index }) => ({ lat: parseNumeric(row[lat.name]), lon: parseNumeric(row[lon.name]), value: metric ? parseNumeric(row[metric]) : 1, index })).filter(p => p.lat !== null && p.lon !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180).slice(0, 2000) : [];
  let cohortRetention = [];
  if (cohort) {
    const entities = new Map();
    for (const { row } of rows) {
      if (!present(row[cohort.entity])) continue;
      const cohortTime = Date.parse(row[cohort.cohortDate]), activityTime = Date.parse(row[cohort.activityDate]);
      if (!Number.isFinite(cohortTime) || !Number.isFinite(activityTime)) continue;
      const id = String(row[cohort.entity]);
      const cohortMonth = new Date(cohortTime).toISOString().slice(0, 7);
      const activityMonth = new Date(activityTime).toISOString().slice(0, 7);
      const entity = entities.get(id) ?? { cohortMonth, activityMonths: new Set() };
      if (cohortMonth < entity.cohortMonth) entity.cohortMonth = cohortMonth;
      entity.activityMonths.add(activityMonth);
      entities.set(id, entity);
    }
    const cohorts = new Map();
    for (const entity of entities.values()) {
      if (!cohorts.has(entity.cohortMonth)) cohorts.set(entity.cohortMonth, { cohort: entity.cohortMonth, size: 0, active: Array(12).fill(0) });
      const entry = cohorts.get(entity.cohortMonth);
      entry.size++;
      const start = new Date(`${entity.cohortMonth}-01T00:00:00Z`);
      for (const month of entity.activityMonths) {
        const activity = new Date(`${month}-01T00:00:00Z`);
        const period = (activity.getUTCFullYear() - start.getUTCFullYear()) * 12 + activity.getUTCMonth() - start.getUTCMonth();
        if (period >= 0 && period < 12) entry.active[period]++;
      }
    }
    cohortRetention = [...cohorts.values()].sort((a, b) => a.cohort.localeCompare(b.cohort)).slice(-24).map(entry => ({
      cohort: entry.cohort, size: entry.size,
      periods: entry.active.map((active, period) => ({ period, active, retention: active / entry.size * 100 })),
    }));
  }
  let customChart = null;
  if (builder) {
    if (builder.type === 'scatter') {
      const points = rows.map(({ row, index }) => ({ x: parseNumeric(row[builder.x]), y: parseNumeric(row[builder.y]), index }))
        .filter(point => point.x !== null && point.y !== null);
      customChart = {
        ...builder, data: [],
        points: points.slice(0, 2000),
        truncated: points.length > 2000,
      };
    } else {
      const groups = new Map();
      for (const { row } of rows) {
        const rawX = row[builder.x];
        if (!present(rawX)) continue;
        const dateValue = builder.aggregation === 'YOY_PCT' ? Date.parse(rawX) : NaN;
        if (builder.aggregation === 'YOY_PCT' && !Number.isFinite(dateValue)) continue;
        const label = builder.aggregation === 'YOY_PCT' ? new Date(dateValue).toISOString().slice(0, 7) : String(rawX);
        const group = groups.get(label) ?? { label, values: [], count: 0 };
        group.count++;
        if (builder.aggregation === 'COUNT') group.values.push(1);
        else {
          const value = parseNumeric(row[builder.y]);
          if (value !== null) group.values.push(value);
        }
        groups.set(label, group);
      }
      let data = [...groups.values()].map(group => ({ label: group.label, value: aggregate(group.values, builder.aggregation), count: group.count }));
      if (builder.aggregation === 'YOY_PCT') {
        const byMonth = new Map(data.map(point => [point.label, point.value]));
        data = data.map(point => {
          const prior = byMonth.get(`${Number(point.label.slice(0, 4)) - 1}${point.label.slice(4)}`);
          return { ...point, value: prior === null || prior === undefined || prior === 0 || point.value === null ? null : (point.value - prior) / Math.abs(prior) * 100 };
        });
      }
      data.sort((a, b) => a.label.localeCompare(b.label));
      customChart = { ...builder, data: data.slice(0, 100), points: [], truncated: data.length > 100 };
    }
  }
  const recommendationDetails = [];
  if (stats.count) recommendationDetails.push({
    kind: 'distribution',
    score: Math.min(1, .25 + stats.outliers / stats.count * 5),
    rationale: `${stats.count} numeric observations; ${stats.outliers} fall outside the 1.5×IQR fences.`,
  });
  if (trend.length > 1) recommendationDetails.push({
    kind: 'trend',
    score: Math.abs(fit?.pearson ?? 0),
    rationale: `${trend.length} calendar months; linear time-trend correlation r = ${fit?.pearson?.toFixed(3) ?? 'unavailable'}.`,
  });
  if (ranking.length) recommendationDetails.push({
    kind: 'ranking',
    score: Math.min(1, Math.abs(ranking[0].value) / Math.max(sum(ranking.map(item => Math.abs(item.value))), 1)),
    rationale: `${ranking.length} categories; largest category contributes ${((Math.abs(ranking[0].value) / Math.max(sum(ranking.map(item => Math.abs(item.value))), 1)) * 100).toFixed(1)}% of absolute category totals.`,
  });
  if (compositionAllowed) recommendationDetails.push({
    kind: 'composition',
    score: Math.min(1, sum(ranking.slice(0, 3).map(item => item.value)) / total),
    rationale: `Top three categories account for ${(sum(ranking.slice(0, 3).map(item => item.value)) / total * 100).toFixed(1)}% of non-negative total.`,
  });
  if (relation?.pearson !== null && relation?.pearson !== undefined) recommendationDetails.push({
    kind: 'relationship',
    score: Math.abs(relation.pearson),
    rationale: `${pairs.length} valid pairs; Pearson r = ${relation.pearson.toFixed(3)}.`,
  });
  const correlations = matrix.flatMap((row, i) => row.values.slice(i + 1).map(cell => cell.pearson)).filter(Number.isFinite);
  if (correlations.length) {
    const strongest = correlations.reduce((best, value) => Math.abs(value) > Math.abs(best) ? value : best, correlations[0]);
    recommendationDetails.push({ kind: 'correlation', score: Math.abs(strongest), rationale: `Strongest pairwise Pearson correlation is r = ${strongest.toFixed(3)} across complete observations.` });
  }
  if (geo.length) recommendationDetails.push({ kind: 'geospatial', score: Math.min(1, geo.length / 100), rationale: `${geo.length} rows contain valid latitude/longitude coordinates.` });
  if (textColumns.length && terms.size) recommendationDetails.push({ kind: 'text', score: Math.min(1, terms.size / 20), rationale: `${terms.size} recurring terms were found in available text fields; lexicon sentiment is exploratory.` });
  recommendationDetails.sort((a, b) => b.score - a.score || a.kind.localeCompare(b.kind));
  return { version: 1, dataset: { id: dataset.id, name: dataset.name, created_at: dataset.created_at, sourceRows: dataset.rows.length },
    schema, mapping: { metric, dimension, date, second, segment }, filters, rowCount: rows.length,
    dictionary: { formula: metric ? `SUM(${metric})` : 'COUNT(rows)', grain: 'Filtered source rows; trends grouped by UTC calendar month', exclusions: 'Null and non-numeric metric cells excluded; missing dimensions retained; filters use exact matches.', forecast: 'OLS monthly sum extrapolation; normal approximate prediction intervals (not calibrated); six months; gaps assumed zero activity.', sentiment: 'Small English lexicon, per text cell; no negation handling. Exploratory only.' },
    stats, inference: { meanCI: meanConfidence(values), hypothesis, contingency }, distributions, decomposition, stacked, shifts, matrixCells: [...matrixCells.values()].slice(0, 400),
    kpi: { actual: metric ? stats.sum : rows.length, latest, previous, delta: previous === null || latest === null ? null : latest - previous, deltaPct: previous ? (latest - previous) / Math.abs(previous) * 100 : null, target, variance: target === null ? null : (metric ? stats.sum : rows.length) - target },
    ranking: ranking.slice(0, 200), rankingTruncated: ranking.length > 200, composition, trend, forecast, histogram, scatter: pairs.slice(0, 2000), relation, matrix,
    text: { terms: [...terms].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([label, value]) => ({ label, value })), sentiment }, geo,
    quality: { duplicates, anomalies, missing: schema.map(c => ({ name: c.name, count: rows.filter(({ row }) => !present(row[c.name])).length })) },
    evidence: rows.slice(0, 100).map(({ row, index }) => ({ index, row })), evidenceTruncated: rows.length > 100,
    recommendations: [metric && 'distribution', date && 'trend', dimension && 'ranking', compositionAllowed && 'composition', relation && 'relationship', geo.length && 'geospatial', textColumns.length && 'text'].filter(Boolean),
    recommendationDetails,
    filterOptions, cohortRetention,
    customChart };
}

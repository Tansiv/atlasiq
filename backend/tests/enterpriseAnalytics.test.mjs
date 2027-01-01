import assert from 'node:assert/strict';
import { analyzeDataset, describe, inferSchema, regression } from '../lib/enterpriseAnalytics.mjs';

const dataset = (rows) => ({ id: 'fixture', name: 'Test dataset', created_at: '2026-01-01T00:00:00Z', columns: Object.keys(rows[0] ?? {}), rows });
assert.deepEqual(describe([]).count, 0);
const stats = describe([1, 2, 3, 4, null, NaN]);
assert.equal(stats.sum, 10); assert.equal(stats.median, 2.5); assert.equal(stats.p25, 1.75);
assert.ok(Math.abs(stats.std - Math.sqrt(5 / 3)) < 1e-12);
assert.equal(regression([[0, 1], [1, 3], [2, 5]]).slope, 2);
assert.equal(regression([[1, 1], [1, 2], [1, 3]]), null);
assert.equal(describe([5, 5, 5]).outliers, 0);

// Three unrelated domains exercise auto-mapping without fixture data in the application.
const sales = dataset(Array.from({ length: 36 }, (_, i) => ({ id: i, date: `2026-${String(i % 12 + 1).padStart(2, '0')}-01`, region: i % 2 ? 'East' : 'West', revenue: (i % 12 + 1) * 100, cost: (i % 12 + 1) * 60 })));
const a = analyzeDataset(sales, { metric: 'revenue', dimension: 'region', target: 30000 });
assert.equal(a.mapping.date, 'date'); assert.equal(a.schema.find(c => c.name === 'id').semantic, 'id_key');
assert.equal(a.stats.sum, 23400); assert.equal(a.forecast.length, 6); assert.equal(a.kpi.variance, -6600);
assert.ok(a.recommendationDetails.every((item, index, list) => index === 0 || list[index - 1].score >= item.score));
assert.deepEqual(analyzeDataset(sales, { metric: 'revenue', dimension: 'region', testGroups: { left: 'West', right: 'East' } }).inference.hypothesis.groups, ['West', 'East']);
assert.throws(() => analyzeDataset(sales, { metric: 'revenue', dimension: 'region', testGroups: { left: 'East', right: 'East' } }));
assert.equal(a.forecast[0].value, 3900); assert.equal(a.forecast[0].label, '2027-01');
assert.equal(a.histogram.reduce((n, b) => n + b.count, 0), 36);
assert.equal(a.matrix.find(r => r.name === 'revenue').values.find(c => c.name === 'cost').spearman, 1);
assert.equal(analyzeDataset(sales, { metric: 'revenue', dimension: 'region', filters: { region: 'East' } }).rowCount, 18);
assert.equal(analyzeDataset(sales, { start: '2026-02-01', end: '2026-02-28' }).rowCount, 3);
assert.equal(analyzeDataset(sales, { scenario: 10 }).forecast[0].scenario, 4290);
assert.deepEqual(analyzeDataset(sales, { filters: { region: 'absent' } }).evidence, []);

const logistics = dataset([{ shipment_id: 'a', city: 'Dhaka', latitude: 23.8, longitude: 90.4, volume: 10 }, { shipment_id: 'b', city: 'Paris', latitude: 48.8, longitude: 2.3, volume: 20 }, { shipment_id: 'c', city: 'Invalid', latitude: 120, longitude: 200, volume: 4 }]);
const l = analyzeDataset(logistics);
assert.equal(l.geo.length, 2); assert.equal(l.forecast.length, 0); assert.equal(l.mapping.metric, 'volume');
assert.ok(l.recommendations.includes('geospatial'));
const survey = dataset([{ ticket_id: 'a', category: 'Support', rating: 1, message: 'terrible broken poor service' }, { ticket_id: 'b', category: 'Support', rating: 5, message: 'great helpful excellent service' }, { ticket_id: 'c', category: 'Billing', rating: null, message: 'invoice payment query' }]);
const s = analyzeDataset(survey);
assert.equal(s.text.sentiment.negative, 1); assert.equal(s.text.sentiment.positive, 1); assert.equal(s.text.sentiment.neutral, 1);
assert.equal(s.text.terms.find(t => t.label === 'service').value, 2);
assert.equal(s.stats.count, 2); assert.equal(s.quality.missing.find(c => c.name === 'rating').count, 1);
assert.equal(inferSchema(['reading'], Array.from({ length: 30 }, (_, i) => ({ reading: i * 7 })))[0].semantic, 'numeric_continuous');
const gap = analyzeDataset(dataset([{ date: '2026-01-01', value: 10 }, { date: '2026-03-01', value: 30 }]));
assert.equal(gap.trend.length, 3); assert.equal(gap.trend[1].value, 0);
const negative = analyzeDataset(dataset([{ category: 'a', amount: -1 }, { category: 'b', amount: 3 }]));
assert.equal(negative.composition.length, 0);
const custom = dataset([
  { month: '2025-01-15', category: 'A', value: 10 },
  { month: '2025-01-20', category: 'A', value: 20 },
  { month: '2026-01-15', category: 'A', value: 45 },
  { month: '2026-01-20', category: 'B', value: 15 },
]);
assert.deepEqual(analyzeDataset(custom, { builder: { type: 'bar', x: 'category', y: 'value', aggregation: 'AVG' } }).customChart.data, [
  { label: 'A', value: 25, count: 3 }, { label: 'B', value: 15, count: 1 },
]);
assert.equal(analyzeDataset(custom, { builder: { type: 'bar', x: 'category', y: null, aggregation: 'COUNT' } }).customChart.data[0].value, 3);
assert.equal(analyzeDataset(custom, { builder: { type: 'line', x: 'month', y: 'value', aggregation: 'YOY_PCT' } }).customChart.data.find(p => p.label === '2026-01').value, 100);
assert.deepEqual(analyzeDataset(custom, { builder: { type: 'bar', x: 'category', y: 'value', aggregation: 'P90' } }).customChart.data[0].value, 40);
assert.throws(() => analyzeDataset(custom, { builder: { type: 'bar', x: 'value', y: 'category', aggregation: 'SUM' } }));
assert.throws(() => analyzeDataset(custom, { builder: { type: 'line', x: 'category', y: 'value', aggregation: 'YOY_PCT' } }));
const cohortData = dataset([
  { customer_id: 'c1', signup_date: '2026-01-03', event_date: '2026-01-04' },
  { customer_id: 'c1', signup_date: '2026-01-03', event_date: '2026-02-01' },
  { customer_id: 'c2', signup_date: '2026-01-06', event_date: '2026-01-06' },
  { customer_id: 'c2', signup_date: '2026-01-06', event_date: '2026-03-01' },
  { customer_id: 'c3', signup_date: '2026-02-02', event_date: '2026-02-03' },
]);
const retention = analyzeDataset(cohortData, { cohort: { entity: 'customer_id', cohortDate: 'signup_date', activityDate: 'event_date' } }).cohortRetention;
assert.deepEqual(retention[0].periods.slice(0, 3).map(period => period.retention), [100, 50, 50]);
assert.equal(retention[0].size, 2);
assert.deepEqual(Object.keys(retention[0]).sort(), ['cohort', 'periods', 'size']);
assert.throws(() => analyzeDataset(cohortData, { cohort: { entity: 'signup_date', cohortDate: 'event_date', activityDate: 'event_date' } }));
const multi = analyzeDataset(dataset(Array.from({ length: 8 }, (_, i) => ({ category: `c${i}`, value: i + 1 }))));
assert.equal(multi.composition.length, 6); assert.equal(multi.composition.at(-1).value, 6);
assert.deepEqual(analyzeDataset(dataset([])).stats.count, 0);
for (const opts of [null, [], { metric: 'id' }, { bins: 1 }, { bins: 2.5 }, { target: -1 }, { scenario: Infinity }, { filters: { id: '1' } }, { start: 'invalid' }, { start: '2026-04-01', end: '2026-01-01' }]) assert.throws(() => analyzeDataset(sales, opts));
console.log('Enterprise analytics: sales, logistics, support, statistics and boundary regressions passed.');

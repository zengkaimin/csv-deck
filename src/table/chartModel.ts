import { parseNumber } from '../csv/types.ts';
import { parseMultiSelect } from './richFields.ts';
import type { Column, TableModel } from './viewModel.ts';

/**
 * Pure aggregation engine for the interactive Chart / Pivot Summary view.
 *
 * Runs strictly over `model.visible` (filtered rows) so every chart updates
 * live as filters or search change, with zero external charting dependencies.
 */

export type ChartMetric = 'count' | 'sum' | 'average' | 'min' | 'max';
export type ChartType = 'bar' | 'line' | 'pie';
export type ChartSort = 'value-desc' | 'label-asc';

export interface ChartConfig {
	groupKey: string | null;
	metric: ChartMetric;
	valueKey: string | null;
	chartType: ChartType;
	sort: ChartSort;
}

export const CHART_METRICS: readonly ChartMetric[] = ['count', 'sum', 'average', 'min', 'max'];
export const CHART_TYPES: readonly ChartType[] = ['bar', 'line', 'pie'];
export const CHART_SORTS: readonly ChartSort[] = ['value-desc', 'label-asc'];

export interface ChartBucket {
	key: string;
	label: string;
	empty: boolean;
	count: number;
	value: number;
	share: number;
	rows: number[];
}

export interface ChartSummary {
	totalRows: number;
	groupCount: number;
	metricTotal: number;
	metricAverage: number | null;
	maxValue: number;
	topBucket: ChartBucket | null;
	buckets: ChartBucket[];
}

export interface ChartOptions {
	groupColumn: Column;
	metric: ChartMetric;
	valueColumn: Column | null;
	sort: ChartSort;
	/** When true, splits multi-select cells into individual tag counts. */
	isMultiSelect?: boolean;
	emptyLabel?: string;
	otherLabel?: string;
	maxBuckets?: number;
}

export function buildChartSummary(model: TableModel, options: ChartOptions): ChartSummary {
	const totalRows = model.visible.length;
	const maxBuckets = options.maxBuckets ?? 16;
	const emptyLabel = options.emptyLabel ?? '(Empty)';
	const otherLabel = options.otherLabel ?? 'Other';

	const acc = new Map<
		string,
		{ label: string; empty: boolean; count: number; nums: number[]; rows: number[] }
	>();

	for (const rowIndex of model.visible) {
		const rawGroup = model.values.text(rowIndex, options.groupColumn).trim();
		const tags =
			options.isMultiSelect && rawGroup !== ''
				? parseMultiSelect(rawGroup)
				: [rawGroup];
		const numVal =
			options.metric !== 'count' && options.valueColumn
				? parseNumber(model.values.text(rowIndex, options.valueColumn).trim())
				: null;

		for (const tag of tags) {
			const empty = tag === '';
			const key = empty ? '' : tag.toLowerCase();
			let entry = acc.get(key);
			if (!entry) {
				entry = { label: empty ? emptyLabel : tag, empty, count: 0, nums: [], rows: [] };
				acc.set(key, entry);
			}
			entry.count++;
			entry.rows.push(rowIndex);
			if (numVal !== null) entry.nums.push(numVal);
		}
	}

	const rawBuckets: ChartBucket[] = [];
	for (const [key, entry] of acc) {
		const value = computeMetric(options.metric, entry.count, entry.nums);
		rawBuckets.push({
			key,
			label: entry.label,
			empty: entry.empty,
			count: entry.count,
			value,
			share: 0,
			rows: entry.rows,
		});
	}

	rawBuckets.sort((a, b) => {
		if (options.sort === 'label-asc') {
			if (a.empty !== b.empty) return a.empty ? 1 : -1;
			return a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' });
		}
		if (b.value !== a.value) return b.value - a.value;
		return b.count - a.count || a.label.localeCompare(b.label);
	});

	const groupCount = rawBuckets.length;
	let buckets = rawBuckets;
	if (rawBuckets.length > maxBuckets) {
		const head = rawBuckets.slice(0, maxBuckets - 1);
		const tail = rawBuckets.slice(maxBuckets - 1);
		const tailCount = tail.reduce((sum, item) => sum + item.count, 0);
		const tailRows = tail.flatMap((item) => item.rows);
		const tailValue =
			options.metric === 'average'
				? roundVal(tail.reduce((sum, item) => sum + item.value * item.count, 0) / Math.max(1, tailCount))
				: options.metric === 'min'
					? Math.min(...tail.map((item) => item.value))
					: options.metric === 'max'
						? Math.max(...tail.map((item) => item.value))
						: roundVal(tail.reduce((sum, item) => sum + item.value, 0));
		buckets = [
			...head,
			{
				key: '__other__',
				label: `${otherLabel} (${tail.length})`,
				empty: false,
				count: tailCount,
				value: tailValue,
				share: 0,
				rows: tailRows,
			},
		];
	}

	const positiveSum = buckets.reduce((sum, b) => sum + Math.max(0, b.value), 0);
	let maxValue = 0;
	for (const bucket of buckets) {
		if (Math.abs(bucket.value) > maxValue) maxValue = Math.abs(bucket.value);
		bucket.share = positiveSum > 0 ? Math.max(0, bucket.value) / positiveSum : 0;
	}

	let metricTotal = totalRows;
	let metricAverage: number | null = null;
	if (options.metric !== 'count' && options.valueColumn) {
		let sum = 0;
		let count = 0;
		for (const rowIndex of model.visible) {
			const n = parseNumber(model.values.text(rowIndex, options.valueColumn).trim());
			if (n !== null) {
				sum += n;
				count++;
			}
		}
		metricTotal = roundVal(sum);
		metricAverage = count > 0 ? roundVal(sum / count) : null;
	}

	return {
		totalRows,
		groupCount,
		metricTotal,
		metricAverage,
		maxValue,
		topBucket: rawBuckets[0] ?? null,
		buckets,
	};
}

function computeMetric(metric: ChartMetric, count: number, nums: readonly number[]): number {
	if (metric === 'count') return count;
	if (nums.length === 0) return 0;
	switch (metric) {
		case 'sum':
			return roundVal(nums.reduce((a, b) => a + b, 0));
		case 'average':
			return roundVal(nums.reduce((a, b) => a + b, 0) / nums.length);
		case 'min':
			return roundVal(Math.min(...nums));
		case 'max':
			return roundVal(Math.max(...nums));
	}
}

function roundVal(n: number): number {
	return Math.round(n * 1e4) / 1e4;
}

/** Picks the best default categorical column for the Chart view. */
export function pickDefaultChartGroup(
	model: TableModel,
	pillKeys: ReadonlySet<string>,
	preferredKey: string | null,
): Column | null {
	if (model.columns.length === 0) return null;
	if (preferredKey) {
		const hit = model.columns.find((col) => col.key === preferredKey);
		if (hit) return hit;
	}
	const pillCol = model.columns.find((col) => pillKeys.has(col.key));
	if (pillCol) return pillCol;
	const textCol = model.columns.find((col) => col.type === 'text' || col.type === 'boolean');
	return textCol ?? model.columns[0] ?? null;
}

export interface MermaidChartSpec {
	chartType: ChartType;
	title: string;
	yAxisLabel: string;
	/** Max number of buckets plotted in the diagram (default 12 so axes stay legible). */
	maxBuckets?: number;
}

/**
 * Generates standard Mermaid diagram source (`xychart-beta` or `pie showData`)
 * compatible with Obsidian's built-in Pele engine (1.15+) and Mermaid fallback.
 * Returns null when there are no plottable data points (e.g. pie with no positive values).
 */
export function buildMermaidChartSource(summary: ChartSummary, spec: MermaidChartSpec): string | null {
	const limit = spec.maxBuckets ?? 12;
	const title = sanitizeQuoted(spec.title, 60);

	if (spec.chartType === 'pie') {
		const positive = summary.buckets.filter((b) => b.value > 0).slice(0, limit);
		if (positive.length === 0) return null;
		const lines = ['pie showData'];
		if (title) lines.push(`    title "${title}"`);
		for (const bucket of positive) {
			const label = sanitizePieLabel(bucket.label, 28);
			lines.push(`    "${label}" : ${formatMermaidNumber(bucket.value)}`);
		}
		return lines.join('\n');
	}

	// Bar & line plots exclude the synthetic "__other__" tail bucket so high-cardinality
	// columns (e.g. hundreds of unique tags) keep their Top N bars legible instead of
	// being squashed by a massive catch-all "Other" bar. Pie keeps "__other__" so slices sum to 100%.
	const items = summary.buckets.filter((bucket) => bucket.key !== '__other__').slice(0, limit);
	if (items.length === 0) return null;

	const xLabels = items.map((bucket) => `"${sanitizeQuoted(bucket.label, 16)}"`).join(', ');
	const values = items.map((bucket) => bucket.value);
	const [yMin, yMax] = niceAxisBounds(values);
	const yLabel = sanitizeQuoted(spec.yAxisLabel, 32);
	const series = values.map((v) => formatMermaidNumber(v)).join(', ');
	const seriesKind = spec.chartType === 'line' ? 'line' : 'bar';

	const lines = ['xychart-beta'];
	if (title) lines.push(`    title "${title}"`);
	lines.push(`    x-axis [${xLabels}]`);
	lines.push(`    y-axis "${yLabel}" ${formatMermaidNumber(yMin)} --> ${formatMermaidNumber(yMax)}`);
	lines.push(`    ${seriesKind} [${series}]`);
	return lines.join('\n');
}

/** Wraps Mermaid diagram source in a fenced Markdown code block for pasting into notes. */
export function wrapMermaidCodeFence(source: string): string {
	return `\`\`\`mermaid\n${source}\n\`\`\``;
}

function sanitizeQuoted(raw: string, maxLen: number): string {
	const clean = raw
		.replace(/[\r\n\t]+/g, ' ')
		.replace(/"/g, "'")
		.replace(/[[\]]/g, ' ')
		.trim();
	if (clean.length <= maxLen) return clean;
	return `${clean.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

function sanitizePieLabel(raw: string, maxLen: number): string {
	return sanitizeQuoted(raw.replace(/:/g, ' '), maxLen);
}

function formatMermaidNumber(n: number): string {
	if (!Number.isFinite(n)) return '0';
	const rounded = Math.round(n * 100) / 100;
	return Object.is(rounded, -0) ? '0' : String(rounded);
}

function niceAxisBounds(values: readonly number[]): [number, number] {
	let min = Math.min(...values, 0);
	let max = Math.max(...values, 0);
	if (min === max) {
		return [0, max > 0 ? niceCeil(max * 1.15) : 1];
	}
	if (max > 0) max = niceCeil(max * 1.1);
	if (min < 0) min = -niceCeil(Math.abs(min) * 1.1);
	return [min, max];
}

function niceCeil(value: number): number {
	if (value <= 0) return 0;
	const exp = Math.floor(Math.log10(value));
	const unit = 10 ** exp;
	const norm = value / unit;
	const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
	return roundVal(step * unit);
}

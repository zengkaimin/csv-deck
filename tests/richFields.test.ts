import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseCsv } from '../src/csv/parse.ts';
import { fromStored, isDefaultState, nonLayoutStored, parseData, parseViewState, toStored } from '../src/state.ts';
import {
	buildChartSummary,
	buildMermaidChartSource,
	pickDefaultChartGroup,
	wrapMermaidCodeFence,
} from '../src/table/chartModel.ts';
import {
	compileConditionalRules,
	formatCurrencyValue,
	formatPercentValue,
	matchCellRuleTone,
	matchRowRuleTone,
	multiSelectOptions,
	parseMultiSelect,
	parseProgress,
	parseRating,
	resolveOptionTone,
	toggleMultiSelectValue,
} from '../src/table/richFields.ts';
import { buildModel, emptyViewState } from '../src/table/viewModel.ts';

const SAMPLE_CSV = [
	'title,status,tags,rating,progress,budget',
	'Landing page,Done,"SEO, Design",5,100%,1200',
	'Blog revamp,In Progress,"SEO; Writing",4,0.65,800',
	'Pricing test,In Progress,"Design, Growth",3,50,1500',
	'Bug sweep,Todo,"",2,20%,300',
	'SEO audit,Done,"SEO, Growth",5,90,1000',
].join('\n');

describe('rich field parsers & formatters', () => {
	test('multi-select parses comma/semicolon/Chinese separators and deduplicates', () => {
		assert.deepEqual(parseMultiSelect('SEO, Design; seo，高潜；Growth'), ['SEO', 'Design', '高潜', 'Growth']);
		assert.deepEqual(parseMultiSelect('   '), []);
	});

	test('toggleMultiSelectValue adds and removes tags cleanly', () => {
		assert.equal(toggleMultiSelectValue('SEO, Design', 'Growth'), 'SEO, Design, Growth');
		assert.equal(toggleMultiSelectValue('SEO, Design', 'seo'), 'Design');
		assert.equal(toggleMultiSelectValue('', 'Urgent'), 'Urgent');
	});

	test('multiSelectOptions ranks most frequent tags first', () => {
		assert.deepEqual(multiSelectOptions(['SEO, Design', 'SEO; Growth', 'SEO']), ['SEO', 'Design', 'Growth']);
	});

	test('parseRating handles numbers, clamping, and star glyphs', () => {
		assert.equal(parseRating('4'), 4);
		assert.equal(parseRating('4.6'), 5);
		assert.equal(parseRating('9'), 5);
		assert.equal(parseRating('-2'), 0);
		assert.equal(parseRating('★★★'), 3);
		assert.equal(parseRating(''), 0);
		assert.equal(parseRating('n/a'), 0);
	});

	test('parseProgress handles percentages, integers, and fractional decimals', () => {
		assert.equal(parseProgress('75%'), 75);
		assert.equal(parseProgress('75'), 75);
		assert.equal(parseProgress('0.42'), 42);
		assert.equal(parseProgress('1.0'), 100);
		assert.equal(parseProgress('120%'), 100);
		assert.equal(parseProgress('-5'), 0);
		assert.equal(parseProgress('done'), null);
		assert.equal(parseProgress(''), null);
	});

	test('formatCurrencyValue & formatPercentValue format valid numbers and return null for text', () => {
		assert.equal(formatCurrencyValue('1200', '$'), '$1,200');
		assert.equal(formatCurrencyValue('-49.5', '¥'), '-¥49.50');
		assert.equal(formatCurrencyValue('free', '$'), null);

		assert.equal(formatPercentValue('0.125'), '12.5%');
		assert.equal(formatPercentValue('85%'), '85%');
		assert.equal(formatPercentValue('42'), '42%');
		assert.equal(formatPercentValue('nope'), null);
	});

	test('resolveOptionTone prefers pinned colour override and falls back deterministically', () => {
		const pinned = { done: 1, urgent: 7 };
		assert.equal(resolveOptionTone('Done', pinned), 1);
		assert.equal(resolveOptionTone('URGENT', pinned), 7);
		assert.equal(resolveOptionTone('Todo', pinned), resolveOptionTone('Todo'));
	});
});

describe('conditional formatting rules', () => {
	test('evaluates cell-level and row-level rules without touching CSV', () => {
		const doc = parseCsv(SAMPLE_CSV);
		const model = buildModel(doc, emptyViewState());

		const compiled = compileConditionalRules(
			[
				{ id: 'r1', columnKey: 'status', operator: 'equals', value: 'Done', tone: 1, scope: 'row' },
				{ id: 'r2', columnKey: 'budget', operator: 'gte', value: '1200', tone: 2, scope: 'cell' },
				{ id: 'r3', columnKey: 'tags', operator: 'is_empty', value: '', tone: 7, scope: 'cell' },
			],
			model.columns,
		);

		assert.equal(compiled.length, 3);
		// Row 1 ("Done", budget 1200)
		assert.equal(matchRowRuleTone(compiled, 1, model), 1);
		assert.equal(matchCellRuleTone(compiled, 'budget', '1200'), 2);
		assert.equal(matchCellRuleTone(compiled, 'status', 'Done'), null); // r1 is row-scoped
		// Row 2 ("In Progress", budget 800)
		assert.equal(matchRowRuleTone(compiled, 2, model), null);
		assert.equal(matchCellRuleTone(compiled, 'budget', '800'), null);
		// Row 4 (empty tags)
		assert.equal(matchCellRuleTone(compiled, 'tags', ''), 7);
	});
});

describe('chart & pivot aggregation engine', () => {
	test('aggregates counts, sums, averages, and splits multi-select tags', () => {
		const doc = parseCsv(SAMPLE_CSV);
		const model = buildModel(doc, emptyViewState());
		const statusCol = model.columns.find((c) => c.key === 'status')!;
		const tagsCol = model.columns.find((c) => c.key === 'tags')!;
		const budgetCol = model.columns.find((c) => c.key === 'budget')!;

		const byCount = buildChartSummary(model, {
			groupColumn: statusCol,
			metric: 'count',
			valueColumn: null,
			sort: 'value-desc',
		});
		assert.equal(byCount.totalRows, 5);
		assert.equal(byCount.groupCount, 3);
		assert.equal(byCount.buckets[0]?.count, 2);

		const bySum = buildChartSummary(model, {
			groupColumn: statusCol,
			metric: 'sum',
			valueColumn: budgetCol,
			sort: 'value-desc',
		});
		assert.equal(bySum.metricTotal, 4800);
		assert.equal(bySum.topBucket?.label, 'In Progress');
		assert.equal(bySum.topBucket?.value, 2300);

		const byTag = buildChartSummary(model, {
			groupColumn: tagsCol,
			metric: 'count',
			valueColumn: null,
			sort: 'value-desc',
			isMultiSelect: true,
		});
		assert.equal(byTag.topBucket?.label, 'SEO');
		assert.equal(byTag.topBucket?.count, 3);

		// Collapsing tail into Other when maxBuckets is small
		const collapsed = buildChartSummary(model, {
			groupColumn: tagsCol,
			metric: 'count',
			valueColumn: null,
			sort: 'value-desc',
			isMultiSelect: true,
			maxBuckets: 2,
		});
		assert.equal(collapsed.buckets.length, 2);
		assert.equal(collapsed.buckets[1]?.key, '__other__');

		// Auto-pick prefers categorical/pill column
		const picked = pickDefaultChartGroup(model, new Set(['status']), null);
		assert.equal(picked?.key, 'status');
	});

	test('generates valid Obsidian Pele/Mermaid syntax for bar, line, and pie charts', () => {
		const doc = parseCsv(SAMPLE_CSV);
		const model = buildModel(doc, emptyViewState());
		const statusCol = model.columns.find((c) => c.key === 'status')!;
		const budgetCol = model.columns.find((c) => c.key === 'budget')!;

		const summary = buildChartSummary(model, {
			groupColumn: statusCol,
			metric: 'sum',
			valueColumn: budgetCol,
			sort: 'value-desc',
		});

		const barSrc = buildMermaidChartSource(summary, {
			chartType: 'bar',
			title: 'Budget by "Status"',
			yAxisLabel: 'Sum (Budget)',
		});
		assert.ok(barSrc);
		assert.match(barSrc, /^xychart-beta/);
		assert.ok(barSrc.includes(`title "Budget by 'Status'"`));
		assert.ok(barSrc.includes('x-axis ["In Progress", "Done", "Todo"]'));
		assert.ok(barSrc.includes('bar [2300, 2200, 300]'));

		const lineSrc = buildMermaidChartSource(summary, {
			chartType: 'line',
			title: 'Trend',
			yAxisLabel: 'Sum',
		});
		assert.ok(lineSrc?.includes('line [2300, 2200, 300]'));

		const pieSrc = buildMermaidChartSource(summary, {
			chartType: 'pie',
			title: 'Share',
			yAxisLabel: 'Sum',
		});
		assert.ok(pieSrc);
		assert.match(pieSrc, /^pie showData/);
		assert.ok(pieSrc.includes('"In Progress" : 2300'));
		assert.ok(wrapMermaidCodeFence(pieSrc).startsWith('```mermaid\npie showData'));

		// Pie returns null if no positive values exist
		const zeroSummary = {
			...summary,
			buckets: [{ key: 'neg', label: 'Loss', empty: false, count: 1, value: -50, share: 0, rows: [1] }],
		};
		assert.equal(
			buildMermaidChartSource(zeroSummary, { chartType: 'pie', title: 'Loss', yAxisLabel: 'Val' }),
			null,
		);
		const negBar = buildMermaidChartSource(zeroSummary, { chartType: 'bar', title: 'Loss', yAxisLabel: 'Val' });
		assert.ok(negBar?.includes('-100 --> 0') || negBar?.includes('-60 --> 0') || negBar?.includes('--> 0'));

		// Bar & line omit synthetic "__other__" tail bucket so Top N bars aren't squashed; pie keeps it.
		const withOther = {
			...summary,
			buckets: [
				{ key: 'a', label: 'Top A', empty: false, count: 10, value: 10, share: 0.1, rows: [1] },
				{ key: '__other__', label: 'Other (90)', empty: false, count: 90, value: 90, share: 0.9, rows: [2] },
			],
		};
		const barNoOther = buildMermaidChartSource(withOther, { chartType: 'bar', title: 'Top', yAxisLabel: 'Count' });
		assert.ok(barNoOther && barNoOther.includes('Top A') && !barNoOther.includes('Other (90)'));
		const pieWithOther = buildMermaidChartSource(withOther, { chartType: 'pie', title: 'Share', yAxisLabel: 'Count' });
		assert.ok(pieWithOther && pieWithOther.includes('Other (90)'));
	});
});

describe('multi-dimensional state persistence', () => {
	test('data.json round-trips chart config, boardColumn, fieldFormats, optionColors, and conditionalRules safely', () => {
		const state = emptyViewState();
		state.viewMode = 'chart';
		state.boardColumn = 'status';
		state.chart = {
			groupKey: 'status',
			metric: 'sum',
			valueKey: 'budget',
			chartType: 'line',
			sort: 'label-asc',
		};
		state.fieldFormats = {
			tags: { kind: 'multiSelect' },
			rating: { kind: 'rating' },
			budget: { kind: 'currency', symbol: '¥' },
		};
		state.optionColors = { status: { done: 1, todo: 7 } };
		state.conditionalRules = [
			{ id: 'r1', columnKey: 'budget', operator: 'gt', value: '1000', tone: 2, scope: 'row' },
		];

		const stored = toStored(state);
		assert.equal(isDefaultState(stored), false);

		const parsed = parseData({ files: { 'data.csv': stored } });
		const restored = fromStored(parsed.files['data.csv']);
		assert.equal(restored.viewMode, 'chart');
		assert.equal(restored.boardColumn, 'status');
		assert.deepEqual(restored.chart, state.chart);
		assert.deepEqual(restored.fieldFormats, state.fieldFormats);
		assert.deepEqual(restored.optionColors, state.optionColors);
		assert.deepEqual(restored.conditionalRules, state.conditionalRules);

		// Resetting layout preserves rich schema & conditional rules
		const kept = nonLayoutStored(stored);
		assert.deepEqual(kept.fieldFormats, state.fieldFormats);
		assert.deepEqual(kept.optionColors, state.optionColors);
		assert.deepEqual(kept.conditionalRules, state.conditionalRules);

		// Invalid values are gracefully ignored
		const bad = parseViewState({
			viewMode: 'chart',
			fieldFormats: { a: { kind: 'sparkline' }, b: { kind: 'percent' } },
			optionColors: { status: { ok: 99, done: 1 } },
			conditionalRules: [{ id: 'x', columnKey: 'a', operator: 'nope', value: '1', tone: 0, scope: 'cell' }],
		});
		assert.equal(bad.viewMode, 'chart');
		assert.deepEqual(bad.fieldFormats, { b: { kind: 'percent' } });
		assert.deepEqual(bad.optionColors, { status: { done: 1 } });
		assert.deepEqual(bad.conditionalRules, []);
	});
});

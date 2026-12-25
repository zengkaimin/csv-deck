import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { headerValues } from '../src/csv/document.ts';
import { renameColumn } from '../src/csv/model.ts';
import { parseCsv } from '../src/csv/parse.ts';
import { serializeCsv } from '../src/csv/serialize.ts';
import { History } from '../src/history.ts';
import { changedSettings, fromStored, parseViewState, receiveSettings, toStored } from '../src/state.ts';
import { moveColumnSettings, planColumnRename, sameFormulaTargets, type ColumnRename } from '../src/table/columnRename.ts';
import { renameReference } from '../src/table/formula.ts';
import { buildModel, emptyViewState, hasMissingFilter } from '../src/table/viewModel.ts';

describe('column identity and shared settings', () => {
	test('a rename, undo, redo and reopen all keep filters, formulas and styling on the same data', () => {
		const csv = '报价,数量\n38,4\n16,10\n42,3\n22,8\n';
		const doc = parseCsv(csv);
		const history = new History<ColumnRename>(csv);
		const state = emptyViewState();
		state.filters = { 报价: '> 30' };
		state.fieldFormats = { 报价: { kind: 'currency', symbol: '¥' } };
		state.derived = [{ id: 'total', name: '总价', formula: '[报价] * [数量]' }];
		state.types = { 报价: 'number' };
		state.widths = { 报价: 180 };
		state.optionColors = { 报价: { value: 3 } };
		state.hidden = state.pills = ['报价'];
		state.boardColumn = state.groupBy = '报价';
		state.chart = { groupKey: '数量', metric: 'sum', valueKey: '报价', chartType: 'bar', sort: 'label-asc' };
		state.summaries = { 报价: 'sum' };
		state.conditionalRules = [{ id: 'high', columnKey: '报价', operator: 'equals', value: '38', tone: 1, scope: 'cell' }];
		const check = (text: string, name: string) => {
			const restored = fromStored(parseViewState(JSON.parse(JSON.stringify(toStored(state)))));
			const model = buildModel(parseCsv(text), restored);
			assert.deepEqual(model.visible, [1, 3]);
			const total = model.columns[2];
			assert.ok(total);
			assert.deepEqual(model.visible.map(row => model.values.text(row, total)), ['152', '126']);
			assert.equal(restored.fieldFormats[name]?.symbol, '¥');
			assert.equal(restored.types[name], 'number');
			assert.equal(restored.widths[name], 180);
			assert.equal(restored.optionColors[name]?.value, 3);
			assert.equal(restored.summaries[name], 'sum');
			assert.equal(restored.chart?.valueKey, name);
			assert.equal(restored.conditionalRules[0]?.columnKey, name);
			assert.deepEqual([restored.hidden[0], restored.pills[0], restored.groupBy, restored.boardColumn], Array(4).fill(name));
		};
		const change = planColumnRename(headerValues(doc), 0, '单价', state);
		assert.ok(change);
		renameColumn(doc, 0, '单价');
		history.push(serializeCsv(doc), change);
		moveColumnSettings(state, change);
		check(serializeCsv(doc), '单价');
		state.widths['数量'] = 320;
		check(history.undo(detail => moveColumnSettings(state, detail, true))!, '报价');
		assert.equal(state.widths['数量'], 320);
		check(history.redo(detail => moveColumnSettings(state, detail))!, '单价');
	});

	test('renames references case-insensitively, leaving quoted text and other names untouched', () => {
		assert.equal(renameReference(`"[x]" & '[x]' & [ x ] & [X] & [xx]`, 'X', 'Price'),
			`"[x]" & '[x]' & [Price] & [Price] & [xx]`);
	});

	test('duplicate headers retain positional settings and the first matching formula source', () => {
		const state = emptyViewState();
		state.filters = { '#0': 'A', '#1': 'B' };
		state.derived = [{ id: 'id', name: 'total', formula: '[x]' }];
		assert.equal(planColumnRename(['x', 'y'], 1, 'X', state), null);
		assert.equal(planColumnRename(['x', 'y'], 0, 'total', state), null);
		assert.equal(planColumnRename(['x', 'y'], 0, 'new]', state), null);
		const change = planColumnRename(['x', 'x'], 1, 'y', state);
		assert.ok(change);
		moveColumnSettings(state, change);
		assert.deepEqual(state.filters, { x: 'A', y: 'B' });
		assert.equal(state.derived[0]?.formula, '[x]');
		moveColumnSettings(state, change, true);
		assert.deepEqual(state.filters, { '#0': 'A', '#1': 'B' });
	});

	test('a missing filter never silently expands back to every row', () => {
		const state = emptyViewState();
		state.filters = { old: '> 30' };
		const doc = parseCsv('new\n38\n16\n');
		const model = buildModel(doc, state);
		assert.equal(hasMissingFilter(model.columns, state), true);
		assert.deepEqual(model.visible, []);
		state.filters = {};
		assert.deepEqual(buildModel(doc, state).visible, [1, 2]);
	});

	test('a stale key cannot be overwritten or reattached to a different column', () => {
		const state = emptyViewState();
		state.filters = { price: '> 30', cost: '< 50' };
		state.fieldFormats = { obsolete: { kind: 'currency', symbol: '¥' } };
		assert.equal(planColumnRename(['price', 'qty'], 0, 'cost', state), null);
		assert.equal(planColumnRename(['price', 'qty'], 1, ' obsolete ', state), null);
		assert.deepEqual(state.filters, { price: '> 30', cost: '< 50' });
		assert.ok(planColumnRename(['price', 'qty'], 0, 'amount', state));
	});

	test('a missing formula dependency cannot be captured by renaming another column', () => {
		const state = emptyViewState();
		state.derived = [{ id: 'total', name: 'total', formula: '[ Price ] * [qty]' }];
		assert.equal(planColumnRename(['qty'], 0, 'price', state), null);
		assert.equal(state.derived[0]?.formula, '[ Price ] * [qty]');
		state.derived = [{ id: 'label', name: 'label', formula: '"[price]" & [qty]' }];
		assert.ok(planColumnRename(['qty'], 0, 'price', state));
	});

	test('a pending formula accepts unrelated additions and detects a renamed or rebound dependency', () => {
		const state = emptyViewState();
		const doc = parseCsv('qty,price\n1,40');
		const before = buildModel(doc, state).columns;
		state.derived.push({ name: 'fees', formula: '42', id: 'a' });
		const added = buildModel(doc, state).columns;
		assert.ok(sameFormulaTargets('[ Price ] * 2', before, added));
		assert.ok(sameFormulaTargets('"[fees]" & [qty]', before, added));
		state.derived[0]!.id = 'b';
		const rebound = buildModel(doc, state).columns;
		assert.equal(sameFormulaTargets('[Fees]', added, rebound), false);
		const renamed = buildModel(parseCsv('qty,cost\n1,40'), state).columns;
		assert.equal(sameFormulaTargets('[ Price ] * 2', added, renamed), false);
		assert.ok(sameFormulaTargets('1', added, renamed));
	});

	test('undo restores the original reference spelling and retains later formula edits', () => {
		const state = emptyViewState();
		const original = '[ PRICE ] + [price]';
		state.derived = [
			{ id: 't', name: 'total', formula: original },
			{ id: 'd', name: 'double', formula: '[price] * 2' },
		];
		const change = planColumnRename(['Price'], 0, 'cost', state);
		assert.ok(change);
		moveColumnSettings(state, change);
		assert.equal(state.derived[0]?.formula, '[cost] + [cost]');
		state.derived[1]!.formula = '[cost] * 3';
		moveColumnSettings(state, change, true);
		assert.equal(state.derived[0]?.formula, original);
		assert.equal(state.derived[1]?.formula, '[Price] * 3');
		moveColumnSettings(state, change);
		assert.equal(state.derived[1]?.formula, '[cost] * 3');
	});

	test('redo after resolving duplicate headers preserves both targets of later formulas', () => {
		const state = emptyViewState();
		const change = planColumnRename(['x', 'x'], 0, 'y', state);
		assert.ok(change);
		moveColumnSettings(state, change);
		state.derived = [
			{ id: 'sum', name: 'total', formula: '[x]+[y]' },
			{ id: 'second', name: 'second', formula: '[x]' },
		];
		for (let run = 0; run < 2; run++) {
			assert.equal(moveColumnSettings(state, change, true), true);
			assert.equal(moveColumnSettings(state, change), false);
			assert.deepEqual(state.derived.map(col => col.formula), ['[x]+[y]', '[x]']);
			const model = buildModel(parseCsv('y,x\n2,9'), state);
			assert.deepEqual(model.columns.slice(2).map(col => model.values.text(1, col)), ['11', '9']);
		}
	});

	test('a second tab only sends its own changes and retains its search and mode', () => {
		const a = emptyViewState();
		const b = emptyViewState();
		const before = toStored(b);
		b.search = 'item';
		a.derived.push({ id: 'total', formula: '[price] * 4', name: 'Total' });
		a.viewMode = 'gallery';
		const changes = changedSettings(before, toStored(a));
		const stored = { ...before, ...changes };
		b.widths.price = 210;
		assert.deepEqual(changedSettings(before, toStored(b)), { widths: { price: 210 } });
		assert.deepEqual(fromStored({ ...stored, ...changedSettings(before, toStored(b)) }).derived, a.derived);
		assert.equal(receiveSettings(b, changes), true);
		assert.equal(b.search, 'item');
		assert.equal(b.viewMode, 'grid');
		assert.equal(b.widths.price, 210);
		assert.deepEqual(b.derived, a.derived);
		b.derived.length = 0;
		assert.equal(stored.derived.length, 1);
		assert.deepEqual(changedSettings(stored, { ...stored, derived: [] }), { derived: [] });
	});
});

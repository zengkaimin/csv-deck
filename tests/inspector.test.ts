import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { setAppLanguage } from '../src/i18n.ts';
import { parseCsv } from '../src/csv/parse.ts';
import {
	buildRowCard,
	filterRowCardFields,
	formatRowCardText,
	inspectorPosition,
	isValidBodyRow,
	primaryRowTitle,
	resolveInspectedRow,
	toggleBooleanText,
} from '../src/table/inspectorModel.ts';
import type { ViewState } from '../src/table/viewModel.ts';
import { buildModel, emptyViewState } from '../src/table/viewModel.ts';

// The wording under test is the English; without this the suite follows the machine's locale.
setAppLanguage('en');

function state(parts: Partial<ViewState> = {}): ViewState {
	return { ...emptyViewState(), ...parts };
}

describe('isValidBodyRow', () => {
	test('accepts body rows and rejects header, null, and out-of-bounds indexes', () => {
		const doc = parseCsv('name,price\nApple,10\nPear,20\n');
		assert.equal(isValidBodyRow(null, 1), false);
		assert.equal(isValidBodyRow(doc, null), false);
		assert.equal(isValidBodyRow(doc, 0), false);
		assert.equal(isValidBodyRow(doc, -1), false);
		assert.equal(isValidBodyRow(doc, 1.5), false);
		assert.equal(isValidBodyRow(doc, 1), true);
		assert.equal(isValidBodyRow(doc, 2), true);
		assert.equal(isValidBodyRow(doc, 3), false);
	});
});

describe('resolveInspectedRow', () => {
	test('keeps the current row when it is still visible', () => {
		assert.equal(resolveInspectedRow([3, 1, 2], 2, 1), 2);
	});

	test('falls back to the active row when the current row is no longer visible', () => {
		assert.equal(resolveInspectedRow([3, 1], 2, 1), 1);
	});

	test('falls back to the first visible row when neither current nor active is visible', () => {
		assert.equal(resolveInspectedRow([4, 2], 9, 8), 4);
		assert.equal(resolveInspectedRow([4, 2], null, null), 4);
	});

	test('returns null when no rows are visible', () => {
		assert.equal(resolveInspectedRow([], 1, 1), null);
	});
});

describe('inspectorPosition', () => {
	test('reports display position and neighbours in sorted order', () => {
		assert.deepEqual(inspectorPosition([5, 2, 8], 5), {
			position: 0,
			total: 3,
			prev: null,
			next: 2,
			hidden: false,
		});
		assert.deepEqual(inspectorPosition([5, 2, 8], 2), {
			position: 1,
			total: 3,
			prev: 5,
			next: 8,
			hidden: false,
		});
		assert.deepEqual(inspectorPosition([5, 2, 8], 8), {
			position: 2,
			total: 3,
			prev: 2,
			next: null,
			hidden: false,
		});
	});

	test('marks a row filtered out of view as hidden while allowing a jump back into visible rows', () => {
		assert.deepEqual(inspectorPosition([5, 2], 9), {
			position: -1,
			total: 2,
			prev: 5,
			next: 5,
			hidden: true,
		});
		assert.deepEqual(inspectorPosition([], 9), {
			position: -1,
			total: 0,
			prev: null,
			next: null,
			hidden: true,
		});
	});
});

describe('buildRowCard', () => {
	test('projects file columns, unnamed headers, multi-line text, and derived columns', () => {
		const csv = ['item,price,,notes', 'Apple,12,ok,"line 1\nline 2"', 'Pear,ask us,bad,short', ''].join('\n');
		const doc = parseCsv(csv);
		const model = buildModel(
			doc,
			state({
				derived: [{ id: 'd1', name: 'Double', formula: '[price] * 2' }],
			}),
		);

		const row1 = buildRowCard(model, 1);
		assert.equal(row1.length, 5);
		assert.deepEqual(row1[0], {
			columnIndex: 0,
			key: 'item',
			name: 'item',
			unnamed: false,
			type: 'text',
			value: 'Apple',
			computed: false,
			formula: null,
			error: null,
			hiddenInTable: false,
			asPill: false,
		});
		assert.equal(row1[2]?.name, 'Column 3');
		assert.equal(row1[2]?.unnamed, true);
		assert.equal(row1[3]?.value, 'line 1\nline 2');
		assert.equal(row1[4]?.computed, true);
		assert.equal(row1[4]?.value, '24');
		assert.equal(row1[4]?.formula, '[price] * 2');
		assert.equal(row1[4]?.error, null);

		const row2 = buildRowCard(model, 2);
		assert.equal(row2[4]?.value, '#error');
		assert.ok(row2[4]?.error && row2[4].error.length > 0);
	});
});

describe('formatRowCardText', () => {
	test('formats single-line and multi-line values cleanly for clipboard copy', () => {
		const doc = parseCsv('title,notes,status\nAlpha,"first\nsecond",\n');
		const model = buildModel(doc, state());
		const fields = buildRowCard(model, 1);

		assert.equal(
			formatRowCardText(fields),
			['title: Alpha', 'notes:', '  first', '  second', 'status: '].join('\n'),
		);
	});
});

describe('primaryRowTitle, filterRowCardFields, and toggleBooleanText', () => {
	test('uses first line of column 0 as title and falls back to row number when empty', () => {
		const doc = parseCsv('title,status\n"Book\nsubtitle",Done\n,Pending\n');
		const model = buildModel(doc, emptyViewState());
		assert.equal(primaryRowTitle(buildRowCard(model, 1), 1), 'Book');
		assert.equal(primaryRowTitle(buildRowCard(model, 2), 2), 'Row 2');
	});

	test('filters fields by query and hideEmpty while counting hidden empty fields', () => {
		const doc = parseCsv('name,notes,status,extra\nAlpha,,Done,\n');
		const model = buildModel(doc, emptyViewState());
		const fields = buildRowCard(model, 1, new Set(['extra']), new Set(['status']));

		assert.equal(fields[2]?.asPill, true);
		assert.equal(fields[3]?.hiddenInTable, true);

		const hideEmpty = filterRowCardFields(fields, '', true);
		assert.deepEqual(
			hideEmpty.visible.map((f) => f.key),
			['name', 'status'],
		);
		assert.equal(hideEmpty.hiddenEmptyCount, 2);

		const byValue = filterRowCardFields(fields, 'done', false);
		assert.deepEqual(
			byValue.visible.map((f) => f.key),
			['status'],
		);
	});

	test('preserves boolean spelling conventions when toggling', () => {
		assert.equal(toggleBooleanText('Yes', false), 'No');
		assert.equal(toggleBooleanText('no', true), 'yes');
		assert.equal(toggleBooleanText('TRUE', false), 'FALSE');
		assert.equal(toggleBooleanText('', true), 'true');
	});
});

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
	DEFAULT_SETTINGS,
	MAX_COLUMN_WIDTH,
	MIN_COLUMN_WIDTH,
	fromStored,
	isDefaultState,
	nonLayoutStored,
	parseData,
	parseViewState,
	pruneFiles,
	pruneMissingPaths,
	renamePath,
	toStored,
} from '../src/state.ts';
import type { StoredViewState } from '../src/state.ts';
import { emptyViewState } from '../src/table/viewModel.ts';

describe('parseData', () => {
	test('anything unrecognisable becomes the defaults', () => {
		assert.deepEqual(parseData(null).settings, DEFAULT_SETTINGS);
		assert.deepEqual(parseData('nonsense').settings, DEFAULT_SETTINGS);
		assert.deepEqual(parseData([]).files, {});
	});

	test('reads the settings it knows and defaults the rest', () => {
		const data = parseData({ settings: { showRowNumbers: false, defaultColumnWidth: 'wide' } });
		assert.equal(data.settings.showRowNumbers, false);
		assert.equal(data.settings.defaultColumnWidth, DEFAULT_SETTINGS.defaultColumnWidth);
		assert.equal(data.settings.confirmDestructive, true);
	});

	test('carries the per-file states across', () => {
		const data = parseData({ files: { 'a.csv': { pinned: 2 } } });
		assert.equal(data.files['a.csv']?.pinned, 2);
	});

	test('keeps formulas, summaries and filters in files and validates bad entries', () => {
		const data = parseData({
			files: {
				'a.csv': {
					pinned: 1,
					derived: [
						{ id: 'x', name: 'total', formula: '[price] * 2' },
						{ id: 'x', name: 'duplicate', formula: '1' },
						{ name: 'no id', formula: '1' },
					],
					summaries: { price: 'sum', bad: 'guess', off: 'none' },
					filters: { status: 'done', blank: '   ', bad: 7 },
				},
				'b.csv': { pinned: 2 },
			},
		});
		assert.deepEqual(data.files['a.csv']?.derived, [{ id: 'x', name: 'total', formula: '[price] * 2' }]);
		assert.deepEqual(data.files['a.csv']?.summaries, { price: 'sum' });
		assert.deepEqual(data.files['a.csv']?.filters, { status: 'done' });
		assert.equal(data.files['b.csv']?.pinned, 2);
	});

	test('ignores empty filter boxes when loading files', () => {
		const data = parseData({
			files: {
				'a.csv': { filters: { status: '   ' }, summaries: { price: 'none' } },
			},
		});
		assert.equal('a.csv' in data.files, false);
	});
});

describe('parseViewState', () => {
	test('an unusable sort is no sort', () => {
		assert.deepEqual(parseViewState({ sort: { column: -1 } }).sort, []);
		assert.deepEqual(parseViewState({ sort: 'desc' }).sort, []);
		assert.deepEqual(parseViewState({ sort: [{ column: 0 }, 'nonsense'] }).sort, [{ column: 0, descending: false }]);
	});

	test('a sort written by 0.1.x is still read', () => {
		// One object, not a list. Files people had sorted stay sorted across the
		// upgrade rather than opening in file order once.
		assert.deepEqual(parseViewState({ sort: { column: 3 } }).sort, [{ column: 3, descending: false }]);
	});

	test('a chain keeps its order, and no column twice', () => {
		const raw = { sort: [{ column: 2, descending: true }, { column: 0 }, { column: 2 }] };
		assert.deepEqual(parseViewState(raw).sort, [
			{ column: 2, descending: true },
			{ column: 0, descending: false },
		]);
	});

	test('reads non-empty column filters into stored view state', () => {
		assert.deepEqual(parseViewState({ filters: { a: 'x', b: '  ' } }).filters, { a: 'x' });
	});

	test('only real column types survive', () => {
		assert.deepEqual(parseViewState({ types: { a: 'number', b: 'colour' } }).types, { a: 'number' });
	});

	test('widths are clamped to something usable', () => {
		const state = parseViewState({ widths: { a: 5, b: 5000, c: 200 } });
		assert.equal(state.widths['a'], MIN_COLUMN_WIDTH);
		assert.equal(state.widths['b'], MAX_COLUMN_WIDTH);
		assert.equal(state.widths['c'], 200);
	});

	test('reads view mode, row density, hidden columns, pills, and groupBy safely', () => {
		const parsed = parseViewState({
			viewMode: 'gallery',
			rowDensity: 'tall',
			hidden: ['notes', 'notes', '', 42],
			pills: ['status'],
			groupBy: 'status',
		});
		assert.equal(parsed.viewMode, 'gallery');
		assert.equal(parsed.rowDensity, 'tall');
		assert.deepEqual(parsed.hidden, ['notes']);
		assert.deepEqual(parsed.pills, ['status']);
		assert.equal(parsed.groupBy, 'status');
		assert.equal(isDefaultState(parsed), false);

		const invalid = parseViewState({ viewMode: 'kanban', rowDensity: 'huge', groupBy: '' });
		assert.equal(invalid.viewMode, 'grid');
		assert.equal(invalid.rowDensity, 'compact');
		assert.equal(invalid.groupBy, null);
		assert.equal(isDefaultState(invalid), true);
	});
});

describe('what is kept and what is not', () => {
	test('the search box is not remembered — it is a question, not a setting', () => {
		const stored = toStored({ ...emptyViewState(), search: 'urgent', pinned: 1 });
		assert.equal('search' in stored, false);
		assert.equal(fromStored(stored).search, '');
		assert.equal(fromStored(stored).pinned, 1);
	});

	test('nothing stored means the default state', () => {
		assert.deepEqual(fromStored(undefined), emptyViewState());
	});

	test('derived formulas, summaries and filters are all stored in data.json', () => {
		const stored = toStored({
			...emptyViewState(),
			derived: [{ id: 'a', name: 'x', formula: '1' }],
			summaries: { price: 'sum', note: 'none' },
			filters: { status: '= done', empty: '   ' },
		});
		assert.deepEqual(stored.derived, [{ id: 'a', name: 'x', formula: '1' }]);
		assert.deepEqual(stored.summaries, { price: 'sum' });
		assert.deepEqual(stored.filters, { status: '= done' });
		assert.deepEqual(fromStored(stored).derived, [{ id: 'a', name: 'x', formula: '1' }]);
		assert.deepEqual(fromStored(stored).summaries, { price: 'sum' });
		assert.deepEqual(fromStored(stored).filters, { status: '= done' });

		const kept = nonLayoutStored(stored);
		assert.deepEqual(kept.derived, stored.derived);
		assert.deepEqual(kept.summaries, { price: 'sum' });
		assert.deepEqual(kept.filters, { status: '= done' });
		assert.equal(kept.pinned, 0);
	});

	test('a state that says nothing is recognised as saying nothing', () => {
		assert.equal(isDefaultState(toStored(emptyViewState())), true);
		assert.equal(isDefaultState(toStored({ ...emptyViewState(), pinned: 1 })), false);
		assert.equal(isDefaultState(toStored({ ...emptyViewState(), search: 'x' })), true);
		assert.equal(
			isDefaultState(toStored({ ...emptyViewState(), derived: [{ id: 'a', name: 'x', formula: '1' }] })),
			false,
		);
		assert.equal(isDefaultState(toStored({ ...emptyViewState(), summaries: { a: 'sum' } })), false);
		assert.equal(isDefaultState(toStored({ ...emptyViewState(), filters: { a: '> 10' } })), false);
	});
});

describe('housekeeping', () => {
	function files(count: number): Record<string, StoredViewState> {
		const out: Record<string, StoredViewState> = {};
		for (let i = 0; i < count; i++) out[`file-${i}.csv`] = toStored(emptyViewState());
		return out;
	}

	test('pruneFiles drops the oldest entries first', () => {
		const stored = files(5);
		pruneFiles(stored, 3);
		assert.deepEqual(Object.keys(stored), ['file-2.csv', 'file-3.csv', 'file-4.csv']);
	});

	test('pruneFiles under the limit changes nothing', () => {
		const stored = files(2);
		pruneFiles(stored, 3);
		assert.equal(Object.keys(stored).length, 2);
	});

	test('pruneFiles evicts oldest layout-only entries before entries with derived formulas', () => {
		const stored: Record<string, StoredViewState> = {
			'with-formula.csv': nonLayoutStored({
				derived: [{ id: 'f', name: 'sum', formula: '[a] + 1' }],
				summaries: {},
				filters: {},
			}),
			'plain-1.csv': toStored({ ...emptyViewState(), pinned: 1 }),
			'plain-2.csv': toStored({ ...emptyViewState(), pinned: 1 }),
			'plain-3.csv': toStored({ ...emptyViewState(), pinned: 1 }),
		};
		pruneFiles(stored, 2);
		assert.deepEqual(Object.keys(stored), ['with-formula.csv', 'plain-3.csv']);
	});

	test('pruneMissingPaths removes entries whose CSV no longer exists in the vault', () => {
		const stored = files(3);
		const existing = new Set(['file-1.csv']);
		assert.equal(pruneMissingPaths(stored, (p) => existing.has(p)), true);
		assert.deepEqual(Object.keys(stored), ['file-1.csv']);
		assert.equal(pruneMissingPaths(stored, (p) => existing.has(p)), false);
	});

	test('renamePath follows a moved file', () => {
		const stored: Record<string, StoredViewState> = {
			'old.csv': toStored({ ...emptyViewState(), pinned: 2 }),
		};
		assert.equal(renamePath(stored, 'old.csv', 'new.csv'), true);
		assert.equal(stored['new.csv']?.pinned, 2);
		assert.equal('old.csv' in stored, false);
	});

	test('renaming a file nothing was stored for is not an error', () => {
		assert.equal(renamePath({}, 'a.csv', 'b.csv'), false);
	});
});

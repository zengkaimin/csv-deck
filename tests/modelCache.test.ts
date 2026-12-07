import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { setCell } from '../src/csv/model.ts';
import { parseCsv } from '../src/csv/parse.ts';
import type { ResolvedType } from '../src/csv/types.ts';
import { comparator, preparedComparator } from '../src/csv/types.ts';
import type { ViewState } from '../src/table/viewModel.ts';
import { ModelCache, buildModel, emptyViewState } from '../src/table/viewModel.ts';

/** A fixed-seed generator, so a failure is the same failure on every run. */
function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state * 1664525 + 1013904223) >>> 0;
		return state / 2 ** 32;
	};
}

const POOL = [
	'', ' ', '0', '9', '10', '-3.5', '1e3', '2026', '2026-01-02', '2025-12-31 10:00', '01.02.2026', 'yes', 'no',
	'TRUE', 'n', 'apple', 'Apple', 'äpple', 'banana', 'Note 9', 'Note 10', 'ask us', 'n/a', '#error', ' 7 ',
];

function pick(next: () => number): string {
	return POOL[Math.floor(next() * POOL.length)] ?? '';
}

describe('preparedComparator', () => {
	for (const type of ['text', 'number', 'date', 'boolean'] as ResolvedType[]) {
		for (const descending of [false, true]) {
			test(`agrees with comparator on every pair — ${type}${descending ? ', descending' : ''}`, () => {
				const values = POOL;
				const indexes = values.map((_, index) => index);
				const prepared = preparedComparator(type, descending, indexes, (index) => values[index] ?? '');
				const reference = comparator(type, descending);
				for (const a of indexes) {
					for (const b of indexes) {
						const expected = Math.sign(reference(values[a] ?? '', values[b] ?? ''));
						assert.equal(Math.sign(prepared(a, b)) || 0, expected || 0, `${values[a]} vs ${values[b]}`);
					}
				}
			});
		}
	}
});

function fileFrom(next: () => number, rows: number): string {
	const lines = ['name,amount,when,flag'];
	for (let i = 0; i < rows; i++) {
		lines.push([pick(next), pick(next), pick(next), pick(next)].map((value) => `"${value}"`).join(','));
	}
	return lines.join('\n') + '\n';
}

/** The sort the plugin had before it prepared its keys: the comparator, cell by cell. */
function referenceVisible(text: string, state: ViewState): number[] {
	const doc = parseCsv(text);
	const model = buildModel(doc, { ...state, sort: [] });
	const keys = state.sort.flatMap((entry) => {
		const column = model.columns.find((candidate) => candidate.index === entry.column);
		return column ? [{ column, compare: comparator(column.type, entry.descending) }] : [];
	});
	return [...model.visible].sort((a, b) => {
		for (const key of keys) {
			const result = key.compare(model.values.text(a, key.column), model.values.text(b, key.column));
			if (result !== 0) return result;
		}
		return a - b;
	});
}

describe('sorting with prepared keys', () => {
	test('gives the same order as comparing cell by cell', () => {
		const next = random(7);
		for (let round = 0; round < 60; round++) {
			const text = fileFrom(next, 40);
			const sort = [
				{ column: Math.floor(next() * 4), descending: next() < 0.5 },
				{ column: Math.floor(next() * 4), descending: next() < 0.5 },
			].filter((entry, index, all) => all.findIndex((other) => other.column === entry.column) === index);
			const state = { ...emptyViewState(), sort };
			assert.deepEqual(buildModel(parseCsv(text), state).visible, referenceVisible(text, state));
		}
	});
});

describe('ModelCache', () => {
	test('gives what buildModel gives, through a run of changes', () => {
		const next = random(11);
		const doc = parseCsv(fileFrom(next, 80));
		const cache = new ModelCache();
		const state: ViewState = emptyViewState();
		let version = 0;
		const words = ['a', 'ap', 'app', 'appl', 'n', 'no', 'not', 'note', 'e', '1', '20', '2026-'];

		for (let step = 0; step < 400; step++) {
			const roll = next();
			if (roll < 0.25) state.search = words[Math.floor(next() * words.length)] ?? '';
			else if (roll < 0.35) state.search = state.search + (words[Math.floor(next() * words.length)] ?? '');
			else if (roll < 0.45) state.search = state.search.slice(0, -1);
			else if (roll < 0.55) state.sort = [{ column: Math.floor(next() * 5), descending: next() < 0.5 }];
			else if (roll < 0.62) state.sort = [];
			else if (roll < 0.7) state.filters = next() < 0.5 ? {} : { amount: next() < 0.5 ? '> 5' : 'is not empty' };
			else if (roll < 0.76) state.types = next() < 0.5 ? {} : { name: 'number' };
			else if (roll < 0.82) {
				state.derived = next() < 0.5 ? [] : [{ id: 'x', name: 'double', formula: '[amount] * 2' }];
			} else if (roll < 0.95) {
				setCell(doc, 1 + Math.floor(next() * 80), Math.floor(next() * 4), pick(next));
				version++;
			} else {
				state.widths = { name: 100 + step };
			}

			const cached = cache.build(doc, state, version);
			const fresh = buildModel(doc, state);
			assert.deepEqual(cached.visible, fresh.visible, `step ${step}`);
			assert.deepEqual(
				cached.columns.map((column) => [column.key, column.type]),
				fresh.columns.map((column) => [column.key, column.type]),
			);
			assert.equal(cached.total, fresh.total);
		}
	});

	test('hands back the same model when nothing it depends on changed', () => {
		const doc = parseCsv('a,b\n1,x\n2,y\n');
		const cache = new ModelCache();
		const state = { ...emptyViewState(), sort: [{ column: 0, descending: true }] };
		const first = cache.build(doc, state, 1);
		state.widths = { a: 200 };
		state.pinned = 1;
		assert.equal(cache.build(doc, state, 1), first);
		assert.notEqual(cache.build(doc, state, 2), first);
	});
});

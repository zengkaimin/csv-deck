import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { compareCsvFiles, prioritizeCsvNames } from '../src/csvFileSearch.ts';

function file(path: string) {
	const name = path.slice(path.lastIndexOf('/') + 1);
	return { path, name, basename: name.slice(0, -4) };
}

function result(path: string, matches: [number, number][] = []) {
	return { item: file(path), match: { matches, score: 0 } };
}

describe('CSV file picker', () => {
	test('marks the current position on open and promotes a different exact namesake on search', () => {
		const here = result('客户/报价清单.csv');
		const other = result('采购/报价清单.csv');
		const partial = result('采购/报价清单 2.csv');
		const files = [partial, here, other];
		const paths = (term: string) => prioritizeCsvNames(files, term, here.item.path).map(row => row.item.path);
		assert.deepEqual(paths(''), [here.item.path, partial.item.path, other.item.path]);
		for (const term of ['报价清单', '报价清单.CSV']) {
			assert.equal(paths(term)[0], other.item.path);
		}
		assert.equal(prioritizeCsvNames([partial, here], '报价清单', here.item.path)[0]?.item, here.item);
		assert.equal(prioritizeCsvNames(files, '客户/报价清单', here.item.path), files);
		assert.equal(prioritizeCsvNames(files, '', '不在结果中.csv'), files);
		assert.deepEqual(files, [partial, here, other]);
	});

	test('orders numbers naturally and keeps the same name in different folders together', () => {
		const files = ['A/Week 10.csv', 'Z/Week 2.csv', 'Week 1.csv', 'B/Week 2.csv'].map(file);
		assert.deepEqual(files.sort(compareCsvFiles).map((f) => f.path),
			['Week 1.csv', 'B/Week 2.csv', 'Z/Week 2.csv', 'A/Week 10.csv']);
	});

	test('ranks exact, partial and folder matches without disturbing the fuzzy order within a group', () => {
		const paths = ['sales/first.csv', 'Q2 sales.csv', '2026/SALES.csv', 'sales/last.csv', 'Q1 sales.csv'];
		const results = paths.map((p) => result(p));
		const ranked = prioritizeCsvNames(results, '  Sales ');
		assert.deepEqual(ranked.map((r) => r.item.path),
			['2026/SALES.csv', 'Q2 sales.csv', 'Q1 sales.csv', 'sales/first.csv', 'sales/last.csv']);
		assert.deepEqual(results.map((r) => r.item.path), paths);
		assert.equal(prioritizeCsvNames(results, '   '), results);
	});

	test('promotes an exact filename before the display cut-off and highlights it after a repeated folder name', () => {
		const folders = Array.from({ length: 110 }, (_, n) => result(`报价/附件${n}.csv`, [[0, 2]]));
		const exact = result('📂/报价/报价.csv', [[3, 5]]);
		const top = prioritizeCsvNames([...folders, exact], '报价')[0];
		assert.equal(top?.item, exact.item);
		assert.deepEqual(top?.match.matches, [[6, 8]]);
		assert.deepEqual(exact.match.matches, [[3, 5]]);
	});

	test('preserves native fuzzy and cross-folder matches and supports full filenames with dots', () => {
		const entry = result('Data/客户/报价.2026.csv', [[5, 10]]);
		assert.equal(prioritizeCsvNames([entry], '客户/报价')[0], entry);
		assert.equal(prioritizeCsvNames([entry], '报26')[0], entry);
		assert.deepEqual(prioritizeCsvNames([entry], '报价.2026.CSV')[0]?.match.matches, [[8, 19]]);
		assert.deepEqual(prioritizeCsvNames([], 'nothing'), []);
	});

	test('keeps source offsets when case conversion would change the length and treats punctuation literally', () => {
		const entry = result('İst-报价.csv');
		assert.deepEqual(prioritizeCsvNames([entry], '报价')[0]?.match.matches, [[4, 6]]);
		assert.deepEqual(prioritizeCsvNames([entry], 'İst-报价')[0]?.match.matches, [[0, 6]]);
		const special = result('A[1]+(2).csv');
		assert.deepEqual(prioritizeCsvNames([special], '[1]+(2)')[0]?.match.matches, [[1, 8]]);
		assert.equal(prioritizeCsvNames([special], 'A.')[0], special);
	});
});

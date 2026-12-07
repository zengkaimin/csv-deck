import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseCsv } from '../src/csv/parse.ts';
import { planFindReplace } from '../src/table/findReplaceModel.ts';

describe('planFindReplace', () => {
	const sample = parseCsv(
		[
			'Keyword,Source,Notes',
			'calendar app,Semrush,See Calendar App guide',
			'photo editor,Ahrefs,best photo app',
			'calendar 2026,Semrush,annual calendar',
			'',
		].join('\n'),
	);

	test('matches case-insensitively across all editable columns by default', () => {
		const plan = planFindReplace(sample, {
			find: 'calendar',
			replace: 'planner',
			columnIndex: null,
			caseSensitive: false,
			rows: [1, 2, 3],
			editableColumns: [0, 1, 2],
		});

		assert.equal(plan.matchCount, 4);
		assert.equal(plan.cellCount, 4);
		assert.deepEqual(plan.writes, [
			{ row: 1, column: 0, value: 'planner app' },
			{ row: 1, column: 2, value: 'See planner App guide' },
			{ row: 3, column: 0, value: 'planner 2026' },
			{ row: 3, column: 2, value: 'annual planner' },
		]);
	});

	test('respects case sensitivity, single-column scope, and filtered row subsets', () => {
		const plan = planFindReplace(sample, {
			find: 'Calendar',
			replace: 'Schedule',
			columnIndex: 2,
			caseSensitive: true,
			rows: [1, 3],
			editableColumns: [0, 1, 2],
		});

		assert.equal(plan.matchCount, 1);
		assert.equal(plan.cellCount, 1);
		assert.deepEqual(plan.writes, [{ row: 1, column: 2, value: 'See Schedule App guide' }]);
	});

	test('counts multiple occurrences within the same cell and supports empty replacement', () => {
		const doc = parseCsv('col\nfoo bar foo\n');
		const plan = planFindReplace(doc, {
			find: 'foo',
			replace: '',
			columnIndex: 0,
			caseSensitive: false,
			rows: [1],
			editableColumns: [0],
		});

		assert.equal(plan.matchCount, 2);
		assert.equal(plan.cellCount, 1);
		assert.deepEqual(plan.writes, [{ row: 1, column: 0, value: ' bar ' }]);
	});

	test('returns an empty plan for an empty find string', () => {
		const plan = planFindReplace(sample, {
			find: '',
			replace: 'x',
			columnIndex: null,
			caseSensitive: false,
			rows: [1, 2, 3],
			editableColumns: [0, 1, 2],
		});
		assert.deepEqual(plan, { writes: [], matchCount: 0, cellCount: 0 });
	});
});

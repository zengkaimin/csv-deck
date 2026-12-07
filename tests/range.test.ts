import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { cellCount, parseTsv, planPaste, rangeArea, toTsv } from '../src/table/range.ts';

const order = [5, 3, 9, 1, 7];
const columns = [0, 2, 3];
const cols = [{ index: 0 }, { index: 2, computed: { id: 'x' } }, { index: 3 }];

describe('rangeArea', () => {
	test('covers the rows displayed between the two cells, in display order', () => {
		const area = rangeArea(order, columns, { row: 9, column: 3 }, { row: 3, column: 0 });
		assert.deepEqual(area, { rows: [3, 9], columns: [0, 2, 3], top: 1, left: 0 });
	});

	test('one cell is a range of one', () => {
		const area = rangeArea(order, columns, { row: 1, column: 2 }, { row: 1, column: 2 });
		assert.ok(area);
		assert.equal(cellCount(area), 1);
	});

	test('a corner that is filtered out or hidden is no range at all', () => {
		assert.equal(rangeArea(order, columns, { row: 4, column: 0 }, { row: 5, column: 0 }), null);
		assert.equal(rangeArea(order, columns, { row: 5, column: 1 }, { row: 3, column: 0 }), null);
	});
});

describe('TSV', () => {
	test('round-trips tabs, newlines and quotes through the clipboard format', () => {
		const rows = [
			['plain', 'with\ttab', 'two\nlines'],
			['say "hi"', '', '5" screen'],
		];
		assert.deepEqual(parseTsv(toTsv(rows)), rows);
	});

	test('quotes only what needs it, the way spreadsheets do', () => {
		assert.equal(toTsv([['a', 'b'], ['c', 'd']]), 'a\tb\nc\td');
		assert.equal(toTsv([['x\ny']]), '"x\ny"');
	});

	test('reads what Excel and Sheets put on the clipboard', () => {
		assert.deepEqual(parseTsv('a\tb\r\nc\td\r\n'), [['a', 'b'], ['c', 'd']]);
		assert.deepEqual(parseTsv('"multi\nline"\tz\n'), [['multi\nline', 'z']]);
		assert.deepEqual(parseTsv('only'), [['only']]);
		assert.deepEqual(parseTsv(''), []);
		assert.deepEqual(parseTsv('\r\n'), [['']]);
	});

	test('text that only contains quotes is taken as it stands', () => {
		assert.deepEqual(parseTsv('"Quoted" title'), [['"Quoted" title']]);
		assert.deepEqual(parseTsv('"5" screen\tb'), [['"5" screen', 'b']]);
		assert.deepEqual(parseTsv('"abc\tdef\nghi'), [
			['"abc', 'def'],
			['ghi'],
		]);
		assert.deepEqual(parseTsv('"say ""hi"""'), [['say "hi"']]);
	});

	test('a blank last line after several is not one more row to clear', () => {
		assert.deepEqual(parseTsv('a\n\n'), [['a']]);
		assert.deepEqual(parseTsv('a\tb\r\nc\td\r\n\r\n'), [
			['a', 'b'],
			['c', 'd'],
		]);
	});
});

describe('planPaste', () => {
	const at = (row: number, column: number) => {
		const area = rangeArea(order, columns, { row, column }, { row, column });
		assert.ok(area);
		return area;
	};

	test('lays a block down from the corner in display order, skipping computed columns', () => {
		const plan = planPaste([['a', 'b', 'c'], ['d', 'e', 'f']], order, cols, at(3, 0));
		assert.deepEqual(plan.writes, [
			{ row: 3, column: 0, value: 'a' },
			{ row: 3, column: 3, value: 'c' },
			{ row: 9, column: 0, value: 'd' },
			{ row: 9, column: 3, value: 'f' },
		]);
		assert.equal(plan.skipped, 2);
		assert.deepEqual(plan.end, { row: 9, column: 3 });
		assert.equal(plan.cutRows, 0);
		assert.equal(plan.cutColumns, 0);
	});

	test('stops at the edge of the table and says how much did not fit', () => {
		const plan = planPaste([['1', '2'], ['3', '4'], ['5', '6']], order, cols, at(1, 3));
		assert.deepEqual(plan.writes, [
			{ row: 1, column: 3, value: '1' },
			{ row: 7, column: 3, value: '3' },
		]);
		assert.equal(plan.cutRows, 1);
		assert.equal(plan.cutColumns, 1);
		assert.deepEqual(plan.end, { row: 7, column: 3 });
	});

	test('one value over a selection fills every cell of it', () => {
		const area = rangeArea(order, columns, { row: 5, column: 0 }, { row: 9, column: 3 });
		assert.ok(area);
		const plan = planPaste([['done']], order, cols, area);
		assert.equal(plan.writes.length, 6);
		assert.ok(plan.writes.every((write) => write.value === 'done' && write.column !== 2));
		assert.equal(plan.skipped, 3);
		assert.deepEqual(plan.end, { row: 9, column: 3 });
	});

	test('a ragged block leaves the cells past a short row alone', () => {
		const plan = planPaste([['a', 'b'], ['c']], order, [{ index: 0 }, { index: 3 }], at(5, 0));
		assert.deepEqual(plan.writes, [
			{ row: 5, column: 0, value: 'a' },
			{ row: 5, column: 3, value: 'b' },
			{ row: 3, column: 0, value: 'c' },
		]);
	});

	test('an empty clipboard writes nothing', () => {
		assert.deepEqual(planPaste([], order, cols, at(5, 0)).writes, []);
	});
});

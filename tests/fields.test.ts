import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { booleanWords, columnOptions, isTicked, isUrl, matchOptions, toggledValue } from '../src/table/fields.ts';

describe('booleanWords', () => {
	test('takes the spelling the column uses most, as written', () => {
		assert.deepEqual(booleanWords(['Yes', 'Yes', 'yes', 'No', '', 'n/a']), { on: 'Yes', off: 'No' });
		assert.deepEqual(booleanWords(['TRUE', 'FALSE', 'FALSE']), { on: 'TRUE', off: 'FALSE' });
	});

	test('a column that marks "no" by leaving the cell empty has no "no" word', () => {
		assert.deepEqual(booleanWords(['x', 'yes', '', '']), { on: 'yes', off: null });
	});

	test('a column with every box ticked and no empty cell still knows its "no"', () => {
		assert.deepEqual(booleanWords(['true', 'true', 'yes']), { on: 'true', off: 'false' });
		assert.deepEqual(booleanWords(['Yes', 'Yes']), { on: 'Yes', off: 'No' });
		assert.equal(toggledValue('yes', booleanWords(['true', 'true', 'yes'])), 'false');
	});
});

describe('toggledValue', () => {
	test('writes the column\u2019s own words', () => {
		const words = { on: 'Yes', off: 'No' };
		assert.equal(toggledValue('No', words), 'Yes');
		assert.equal(toggledValue('Yes', words), 'No');
		assert.equal(toggledValue('', words), 'Yes');
	});

	test('unticking a column that never writes "no" empties the cell', () => {
		assert.equal(toggledValue('yes', { on: 'yes', off: null }), '');
	});

	test('ticking a column that has only "no" uses its partner, in the same case', () => {
		assert.equal(toggledValue('FALSE', { on: null, off: 'FALSE' }), 'TRUE');
		assert.equal(toggledValue('No', { on: null, off: 'No' }), 'Yes');
		assert.equal(toggledValue('n', { on: null, off: 'n' }), 'y');
		assert.equal(toggledValue('', { on: null, off: null }), 'true');
	});

	test('leaves a value that is not a yes or no alone', () => {
		assert.equal(toggledValue('n/a', { on: 'yes', off: 'no' }), null);
		assert.equal(isTicked('n/a'), null);
		assert.equal(isTicked(''), false);
		assert.equal(isTicked(' Y '), true);
	});
});

describe('options', () => {
	test('lists distinct values, commonest first, without empties', () => {
		assert.deepEqual(columnOptions(['b', 'a', 'b', '', ' ', 'c', 'a', 'b']), ['b', 'a', 'c']);
	});

	test('matches ignore case, and a match at the start ranks first', () => {
		const options = ['Not done', 'Done', 'Pending', 'done later'];
		assert.deepEqual(matchOptions(options, 'do', 10), ['Done', 'done later', 'Not done']);
		assert.deepEqual(matchOptions(options, '', 2), ['Not done', 'Done']);
		assert.deepEqual(matchOptions(options, 'zzz', 10), []);
	});

	test('a value typed in full comes before longer ones, however common they are', () => {
		assert.deepEqual(matchOptions(['Done later', 'done'], 'Done', 10), ['done', 'Done later']);
	});
});

describe('isUrl', () => {
	test('only a cell that is a web address and nothing else', () => {
		assert.ok(isUrl('https://example.com/1'));
		assert.ok(isUrl(' http://a.b/c?d=e '));
		assert.ok(!isUrl('see https://example.com'));
		assert.ok(!isUrl('example.com'));
		assert.ok(!isUrl('javascript:alert(1)'));
		assert.ok(!isUrl('file:///etc/passwd'));
	});
});

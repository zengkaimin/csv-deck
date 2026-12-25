import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseCsv } from '../src/csv/parse.ts';
import { canResumeEdit, editedText, textareaText } from '../src/csv/textEdit.ts';

describe('CSV text editing', () => {
	test('source and cell editors preserve untouched bytes, including BOM and embedded line endings', () => {
		for (const original of [
			'', 'a,b\n1,2', 'a,b\r\n1,2\r\n', 'a,b\r1,2\r',
			'\uFEFFid,note\r\n1,"a\rb"\n2,c\r3,d\r\n', '一\r\n二\r三\n四',
		]) {
			const input = original.replace(/\r\n?/g, '\n');
			assert.equal(textareaText(original), input);
			assert.equal(editedText(original, input, '\r\n'), original);
		}
	});

	test('local edits preserve surrounding mixed endings, and new lines follow the document', () => {
		const original = '\uFEFF商品,备注\r\n轴承,"待定\r出样"\n滤清器,完成\r';
		const value = textareaText(original);
		assert.equal(editedText(original, value.replace('待定', '周五'), '\r\n'), original.replace('待定', '周五'));
		assert.equal(editedText(original, value.replace('出样', '出样\n跟进'), '\r\n'), original.replace('出样', '出样\r\n跟进'));
		assert.equal(editedText(original, value.replace('待定\n', ''), '\r\n'), original.replace('待定\r', ''));
		assert.equal(editedText('out', 'out\nback', '\r'), 'out\rback');
		assert.equal(editedText('A\r\nB\nC', ''), '');
	});

	test('an unrelated row refresh keeps the unique, unchanged record editable', () => {
		const original = parseCsv('part,price\nDisc,38\nBearing,16\n');
		assert.ok(canResumeEdit(original, original, 2, 1));
		assert.ok(canResumeEdit(original, parseCsv('part,price\nDisc,55\n"Bearing",16\n'), 2, 1));
	});

	test('conflicts, moves, structure changes and ambiguous row identities need review', () => {
		const original = parseCsv('part,price\nDisc,38\nBearing,16\n');
		for (const change of [
			'part,price\nDisc,38\nBearing,79\n',
			'part,price\nDisc,38\nPad,16\n',
			'part,price\nBearing,16\nDisc,38\n',
			'part,price\nPad,79\nDisc,38\nBearing,16\n',
			'part,price\nDisc,38\n',
			'part,cost\nDisc,38\nBearing,16\n',
			'part,price\nBearing,16\nBearing,16\n',
		]) {
			assert.equal(canResumeEdit(original, parseCsv(change), 2, 1), false, change);
		}
		const duplicated = parseCsv('part,price\nBearing,16\nBearing,16\n');
		assert.equal(canResumeEdit(duplicated, original, 2, 1), false);
	});
});

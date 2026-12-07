import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { History } from '../src/history.ts';

describe('History', () => {
	test('starts with nothing to undo', () => {
		const history = new History('a');
		assert.equal(history.canUndo, false);
		assert.equal(history.undo(), null);
	});

	test('undoes back through the edits and redoes forward again', () => {
		const history = new History('one');
		history.push('two');
		history.push('three');

		assert.equal(history.undo(), 'two');
		assert.equal(history.undo(), 'one');
		assert.equal(history.canUndo, false);
		assert.equal(history.redo(), 'two');
		assert.equal(history.redo(), 'three');
		assert.equal(history.canRedo, false);
	});

	test('pushing the same state twice is not an edit', () => {
		const history = new History('a');
		history.push('a');
		assert.equal(history.canUndo, false);
	});

	test('a new edit after an undo abandons the redo stack', () => {
		const history = new History('one');
		history.push('two');
		history.undo();
		history.push('other');
		assert.equal(history.canRedo, false);
		assert.equal(history.undo(), 'one');
	});

	test('the depth is capped, oldest first', () => {
		const history = new History('0', 2);
		history.push('1');
		history.push('2');
		history.push('3');

		assert.equal(history.undo(), '2');
		assert.equal(history.undo(), '1');
		// '0' fell off the bottom.
		assert.equal(history.canUndo, false);
	});

	test('reset forgets everything — the file came from outside', () => {
		const history = new History('one');
		history.push('two');
		history.reset('from disk');
		assert.equal(history.canUndo, false);
		assert.equal(history.canRedo, false);
		history.push('edited');
		assert.equal(history.undo(), 'from disk');
	});
});

describe('History against snapshots', () => {
	test('every undo and redo gives back exactly the text that was pushed', () => {
		let seed = 3;
		const next = () => {
			seed = (seed * 1664525 + 1013904223) >>> 0;
			return seed / 2 ** 32;
		};
		const alphabet = ['a', 'b', ',', '"', '\n', '\r\n', 'é', '😀', ''];
		const edit = (text: string): string => {
			const at = Math.floor(next() * (text.length + 1));
			const cut = Math.floor(next() * 4);
			const insert = Array.from({ length: Math.floor(next() * 4) }, () => alphabet[Math.floor(next() * alphabet.length)]).join('');
			return text.slice(0, at) + insert + text.slice(at + cut);
		};

		const history = new History('start,text\n', 30);
		// The reference: the snapshot stack this class used to keep.
		const past: string[] = [];
		const future: string[] = [];
		let present = 'start,text\n';

		for (let step = 0; step < 3000; step++) {
			const roll = next();
			if (roll < 0.55) {
				const text = edit(present);
				history.push(text);
				if (text !== present) {
					past.push(present);
					if (past.length > 30) past.shift();
					present = text;
					future.length = 0;
				}
			} else if (roll < 0.8) {
				const expected = past.pop() ?? null;
				if (expected !== null) {
					future.push(present);
					present = expected;
				}
				assert.equal(history.undo(), expected, `undo at step ${step}`);
			} else {
				const expected = future.pop() ?? null;
				if (expected !== null) {
					past.push(present);
					present = expected;
				}
				assert.equal(history.redo(), expected, `redo at step ${step}`);
			}
			assert.equal(history.canUndo, past.length > 0);
			assert.equal(history.canRedo, future.length > 0);
		}
	});
});

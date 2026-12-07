import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseCsv } from '../src/csv/parse.ts';
import {
	PILL_TONES,
	activeWikilinkQuery,
	autoFitColumnWidth,
	buildGroupedDisplay,
	buildGroups,
	densitySpec,
	detectImageRef,
	extractLinks,
	matchNoteFiles,
	pickBoardColumn,
	pillTone,
	rowWindow,
	splitHighlight,
	splitWikilinkRuns,
	summarizeSelection,
	viewportHeight,
	visibleColumnsOf,
	wikilinkFromDropText,
} from '../src/table/viewHelpers.ts';
import { buildModel, emptyViewState } from '../src/table/viewModel.ts';

describe('densitySpec', () => {
	test('maps each row density to increasing line clamps and row heights', () => {
		const compact = densitySpec('compact');
		const medium = densitySpec('medium');
		const tall = densitySpec('tall');
		const extra = densitySpec('extra');

		assert.equal(compact.lines, 1);
		assert.equal(medium.lines, 2);
		assert.equal(tall.lines, 4);
		assert.equal(extra.lines, 6);
		assert.ok(compact.desktopHeight < medium.desktopHeight);
		assert.ok(medium.desktopHeight < tall.desktopHeight);
		assert.ok(tall.desktopHeight < extra.desktopHeight);
	});
});

describe('pillTone', () => {
	test('assigns a deterministic tone in range and ignores case and surrounding spaces', () => {
		const tone = pillTone('Done');
		assert.ok(tone >= 0 && tone < PILL_TONES);
		assert.equal(pillTone(' done '), tone);
		assert.equal(pillTone('DONE'), tone);
	});
});

describe('splitHighlight', () => {
	test('splits case-insensitive matches into alternating runs', () => {
		assert.deepEqual(splitHighlight('Alpha Beta alpha', 'alpha'), [
			{ text: 'Alpha', match: true },
			{ text: ' Beta ', match: false },
			{ text: 'alpha', match: true },
		]);
		assert.deepEqual(splitHighlight('Hello', ''), [{ text: 'Hello', match: false }]);
		assert.deepEqual(splitHighlight('', 'a'), []);
	});
});

describe('visibleColumnsOf', () => {
	test('filters out hidden column keys while preserving column order', () => {
		const doc = parseCsv('a,b,c,d\n1,2,3,4\n');
		const model = buildModel(doc, emptyViewState());
		const visible = visibleColumnsOf(model.columns, ['b', 'd']);
		assert.deepEqual(
			visible.map((col) => col.key),
			['a', 'c'],
		);
	});
});

describe('buildGroups & buildGroupedDisplay', () => {
	test('groups visible rows by column type with empty values last and preserves row order within groups', () => {
		const doc = parseCsv(['title,status,score', 'A,Pending,10', 'B,,20', 'C,Done,30', 'D,Pending,5', ''].join('\n'));
		const model = buildModel(doc, emptyViewState());
		const result = buildGroups(model, 'status');
		assert.ok(result);
		assert.deepEqual(
			result.groups.map((g) => ({ key: g.key, label: g.label, empty: g.empty, rows: g.rows })),
			[
				{ key: 'Done', label: 'Done', empty: false, rows: [3] },
				{ key: 'Pending', label: 'Pending', empty: false, rows: [1, 4] },
				{ key: '', label: 'Empty', empty: true, rows: [2] },
			],
		);

		const collapsed = new Set(['Pending']);
		const flat = buildGroupedDisplay(result.groups, collapsed);
		assert.deepEqual(
			flat.map((item) => (item.kind === 'group' ? `G:${item.group.label}:${item.collapsed}` : `R:${item.rowIndex}`)),
			['G:Done:false', 'R:3', 'G:Pending:true', 'G:Empty:false', 'R:2'],
		);
	});

	test('returns null when grouping column is unset or missing', () => {
		const doc = parseCsv('a,b\n1,2\n');
		const model = buildModel(doc, emptyViewState());
		assert.equal(buildGroups(model, null), null);
		assert.equal(buildGroups(model, 'missing'), null);
	});
});

describe('extractLinks', () => {
	test('finds unique URLs and Obsidian wikilinks with optional aliases', () => {
		const text =
			'See https://airtable.com/product., [[Project Plan|The Plan]], [[Daily Note]], and https://airtable.com/product again';
		assert.deepEqual(extractLinks(text), [
			{ kind: 'url', label: 'airtable.com/product', target: 'https://airtable.com/product' },
			{ kind: 'wikilink', label: 'The Plan', target: 'Project Plan' },
			{ kind: 'wikilink', label: 'Daily Note', target: 'Daily Note' },
		]);
		assert.deepEqual(extractLinks('plain text without links'), []);
	});
});

describe('rowWindow', () => {
	const height = 30;
	const viewport = 600;
	const head = 30;

	test('always covers the rows on screen and the overscan around them', () => {
		for (let total = 0; total < 400; total += 37) {
			for (let scrollTop = 0; scrollTop < total * height; scrollTop += 7) {
				const { first, last } = rowWindow(scrollTop, viewport, head, height, total, 8);
				const wantFirst = Math.max(0, Math.floor(scrollTop / height) - 8);
				const wantLast = Math.min(total, Math.ceil((scrollTop + viewport - head) / height) + 8);
				assert.ok(first <= wantFirst, `first ${first} > ${wantFirst}`);
				assert.ok(last >= wantLast, `last ${last} < ${wantLast}`);
				assert.ok(first <= last && last <= total);
			}
		}
	});

	test('moves once per block of rows scrolled, not once per row', () => {
		let changes = 0;
		let previous = rowWindow(0, viewport, head, height, 10_000, 8);
		for (let scrollTop = 1; scrollTop <= 1600 * height; scrollTop++) {
			const next = rowWindow(scrollTop, viewport, head, height, 10_000, 8);
			if (next.first !== previous.first || next.last !== previous.last) changes++;
			previous = next;
		}
		assert.ok(changes <= 1600 / 16 + 1, `${changes} changes`);
	});

	test('an empty table is an empty window', () => {
		assert.deepEqual(rowWindow(0, viewport, head, height, 0, 8), { first: 0, last: 0 });
	});
});

describe('viewportHeight', () => {
	test('a pane not laid out yet, as tall as all its rows, still gets one window of rows', () => {
		const total = 20_000;
		const viewport = viewportHeight(total * 30, 900);
		const { first, last } = rowWindow(0, viewport, 30, 30, total, 8);
		assert.equal(first, 0);
		assert.ok(last < 100, `rendered ${last} rows`);
	});

	test('a laid-out pane uses its own height, with a floor for a pane too short to measure', () => {
		assert.equal(viewportHeight(528, 800), 528);
		assert.equal(viewportHeight(0, 800), 400);
		assert.equal(viewportHeight(600, 0), 400);
	});
});

describe('summarizeSelection', () => {
	test('counts cells, non-empty cells, and computes sum and average over numeric values', () => {
		const stats = summarizeSelection(['10', '20.5', '', 'note', '30.5']);
		assert.deepEqual(stats, {
			cells: 5,
			nonEmpty: 4,
			numericCount: 3,
			sum: 61,
			average: 20.333333,
		});
	});

	test('returns null average when selection has no numeric values', () => {
		const stats = summarizeSelection(['Done', 'Pending', '']);
		assert.deepEqual(stats, {
			cells: 3,
			nonEmpty: 2,
			numericCount: 0,
			sum: 0,
			average: null,
		});
	});
});

describe('autoFitColumnWidth', () => {
	test('accounts for CJK width, pill padding, and clamps within min/max bounds', () => {
		const asciiWidth = autoFitColumnWidth('Code', ['abc', 'def']);
		const cjkWidth = autoFitColumnWidth('标题', ['这是一段较长的中文内容示例']);
		const pillWidth = autoFitColumnWidth('Tag', ['In Progress'], true);
		const plainWidth = autoFitColumnWidth('Tag', ['In Progress'], false);
		const hugeWidth = autoFitColumnWidth('Notes', ['x'.repeat(300)], false, 76, 460);

		assert.ok(asciiWidth >= 76);
		assert.ok(cjkWidth > asciiWidth);
		assert.ok(pillWidth > plainWidth);
		assert.equal(hugeWidth, 460);
	});
});

describe('pickBoardColumn', () => {
	test('prefers explicit key, then pill column, then low-cardinality categorical text column', () => {
		const doc = parseCsv(
			[
				'title,amount,status,owner',
				'Task 1,100,Todo,Alice',
				'Task 2,200,Doing,Bob',
				'Task 3,300,Done,Alice',
				'Task 4,400,Todo,Cara',
				'',
			].join('\n'),
		);
		const model = buildModel(doc, emptyViewState());

		assert.equal(pickBoardColumn(model, new Set(), 'owner')?.key, 'owner');
		assert.equal(pickBoardColumn(model, new Set(['status']), null)?.key, 'status');
		assert.equal(pickBoardColumn(model, new Set(), null)?.key, 'status');
	});
});

describe('wikilink helpers', () => {
	test('splitWikilinkRuns tokenizes text and [[target|alias]] segments', () => {
		assert.deepEqual(splitWikilinkRuns('See [[Alpha]] and [[Beta|Second]]!'), [
			{ kind: 'text', text: 'See ' },
			{ kind: 'wikilink', raw: '[[Alpha]]', target: 'Alpha', label: 'Alpha' },
			{ kind: 'text', text: ' and ' },
			{ kind: 'wikilink', raw: '[[Beta|Second]]', target: 'Beta', label: 'Second' },
			{ kind: 'text', text: '!' },
		]);
		assert.deepEqual(splitWikilinkRuns('plain'), [{ kind: 'text', text: 'plain' }]);
	});

	test('activeWikilinkQuery detects open [[ before caret and ignores closed or multiline spans', () => {
		assert.deepEqual(activeWikilinkQuery('Ref [[proj', 10), { start: 4, query: 'proj' });
		assert.deepEqual(activeWikilinkQuery('[[', 2), { start: 0, query: '' });
		assert.equal(activeWikilinkQuery('[[Done]] next', 13), null);
		assert.equal(activeWikilinkQuery('[[line1\nline2', 13), null);
	});

	test('matchNoteFiles ranks exact and prefix basename matches ahead of path matches', () => {
		const notes = [
			{ basename: 'Overview', path: 'projects/plan/Overview.md' },
			{ basename: 'Plan 2026', path: 'Plan 2026.md' },
			{ basename: 'Plan', path: 'Plan.md' },
			{ basename: 'Weekly Plan', path: 'Weekly Plan.md' },
		];
		const ranked = matchNoteFiles(notes, 'plan').map((n) => n.basename);
		assert.deepEqual(ranked, ['Plan', 'Plan 2026', 'Weekly Plan', 'Overview']);
	});

	test('wikilinkFromDropText parses Obsidian File Explorer drag URIs and raw wikilinks', () => {
		assert.equal(
			wikilinkFromDropText('obsidian://open?vault=MyVault&file=2-Areas%2F%E9%9C%80%E6%B1%82%E8%AF%8D%E6%A0%B9.md'),
			'[[需求词根]]',
		);
		assert.equal(wikilinkFromDropText('[[Project Plan]]'), '[[Project Plan]]');
		assert.equal(wikilinkFromDropText('https://example.com'), null);
	});
});

describe('detectImageRef', () => {
	test('detects direct image URLs and vault image embeds while ignoring non-images', () => {
		assert.deepEqual(detectImageRef('https://cdn.example.com/hero.webp?w=800'), {
			kind: 'url',
			target: 'https://cdn.example.com/hero.webp?w=800',
		});
		assert.deepEqual(detectImageRef('![[cover.png|300]]'), { kind: 'vault', target: 'cover.png' });
		assert.deepEqual(detectImageRef('[[photo.jpg]]'), { kind: 'vault', target: 'photo.jpg' });
		assert.equal(detectImageRef('[[Regular Note]]'), null);
		assert.equal(detectImageRef('https://trends.google.com/trends/explore'), null);
	});
});

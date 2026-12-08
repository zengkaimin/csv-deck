import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { parseCsv } from '../src/csv/parse.ts';
import { findDuplicateRows, planBulkEditColumn, planTrimColumn } from '../src/table/dataCleanModel.ts';
import { buildNoteFromRow, formatYamlValue, sanitizeFileName } from '../src/table/rowToNoteModel.ts';
import { buildModel, emptyViewState } from '../src/table/viewModel.ts';

const DIRTY_CSV = [
	'keyword,source,tags,volume,notes',
	'  Review ,Semrush,"SEO, High",5400,First review note',
	'review,Ahrefs,"SEO",5400,Second duplicate',
	'Generator,Semrush,"Tool, Growth",12000,"Line one\nLine two"',
	'Review,Semrush,"SEO, High",5400,Third duplicate',
	'  Review ,Semrush,"SEO, High",5400,First review note',
].join('\n');

describe('dataCleanModel', () => {
	test('findDuplicateRows detects column duplicates with keep first / keep last and case folding', () => {
		const doc = parseCsv(DIRTY_CSV);

		// Column 0 ("keyword"), ignore case & space, keep first -> rows 2, 4, 5 are duplicates of row 1
		assert.deepEqual(
			findDuplicateRows(doc, { columnIndex: 0, keep: 'first', ignoreCaseAndSpace: true }),
			[2, 4, 5],
		);

		// Keep last -> rows 1, 2, 4 are duplicates of row 5
		assert.deepEqual(
			findDuplicateRows(doc, { columnIndex: 0, keep: 'last', ignoreCaseAndSpace: true }),
			[1, 2, 4],
		);

		// Strict case & whitespace: only row 5 matches row 1 exactly on column 0
		assert.deepEqual(
			findDuplicateRows(doc, { columnIndex: 0, keep: 'first', ignoreCaseAndSpace: false }),
			[5],
		);

		// Entire row match -> row 5 duplicates row 1
		assert.deepEqual(
			findDuplicateRows(doc, { columnIndex: 'all', keep: 'first', ignoreCaseAndSpace: true }),
			[5],
		);

		// Restricted to a filtered row subset
		assert.deepEqual(
			findDuplicateRows(doc, { columnIndex: 0, keep: 'first', ignoreCaseAndSpace: true, rows: [2, 3, 4] }),
			[4],
		);
	});

	test('planTrimColumn returns only cells with leading or trailing whitespace', () => {
		const doc = parseCsv(DIRTY_CSV);
		const writes = planTrimColumn(doc, 0);
		assert.deepEqual(writes, [
			{ row: 1, column: 0, value: 'Review' },
			{ row: 5, column: 0, value: 'Review' },
		]);
	});

	test('planBulkEditColumn updates only rows whose value actually changes and deduplicates row list', () => {
		const doc = parseCsv(DIRTY_CSV);
		const writes = planBulkEditColumn(doc, [1, 2, 2, 3], 1, 'Semrush');
		assert.deepEqual(writes, [{ row: 2, column: 1, value: 'Semrush' }]);
	});
});

describe('rowToNoteModel', () => {
	test('sanitizeFileName strips illegal vault filename characters cleanly', () => {
		assert.equal(sanitizeFileName('SEO / Keyword: "Best"? #1', 'Row 1'), 'SEO Keyword Best 1');
		assert.equal(sanitizeFileName('...  ', 'Row 4'), 'Row 4');
	});

	test('formatYamlValue formats multi-select arrays, booleans, numbers, dates, and quoted strings', () => {
		assert.equal(formatYamlValue('SEO, High', 'text', true), '\n  - "SEO"\n  - "High"');
		assert.equal(formatYamlValue('5400', 'number'), '5400');
		assert.equal(formatYamlValue('yes', 'boolean'), 'true');
		assert.equal(formatYamlValue('2026-05-12', 'date'), '2026-05-12');
		assert.equal(formatYamlValue('He said "hi"', 'text'), '"He said \\"hi\\""');
	});

	test('buildNoteFromRow generates valid YAML frontmatter, source link, and multiline sections', () => {
		const doc = parseCsv(DIRTY_CSV);
		const model = buildModel(doc, emptyViewState());
		const note = buildNoteFromRow(model, 3, {
			fieldFormats: { tags: { kind: 'multiSelect' } },
			sourceCsvPath: 'Data/keywords.csv',
		});

		assert.equal(note.suggestedTitle, 'Generator');
		assert.ok(note.content.startsWith('---\nsource: "[[keywords.csv]]"\n'));
		assert.ok(note.content.includes('keyword: "Generator"'));
		assert.ok(note.content.includes('volume: 12000'));
		assert.ok(note.content.includes('tags:\n  - "Tool"\n  - "Growth"'));
		assert.ok(note.content.includes('# Generator'));
		assert.ok(note.content.includes('## notes\n\nLine one\nLine two'));
	});
});

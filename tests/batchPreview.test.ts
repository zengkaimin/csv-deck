import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { deleteRows, setCell } from '../src/csv/model.ts';
import { parseCsv } from '../src/csv/parse.ts';
import { serializeCsv } from '../src/csv/serialize.ts';
import { BatchPreview, type BatchSource } from '../src/table/batchPreview.ts';
import { findDuplicateRows } from '../src/table/dataCleanModel.ts';
import { planFindReplace } from '../src/table/findReplaceModel.ts';
import { rowSpan } from '../src/table/range.ts';
import { buildGroupedDisplay, buildGroups } from '../src/table/viewHelpers.ts';
import { buildModel, emptyViewState } from '../src/table/viewModel.ts';

const original = 'product,status\nDisc,quoted\nBearing,pending\nPad,quoted\n';
function source(csv = original): BatchSource {
	const doc = parseCsv(csv);
	const { columns, visible } = buildModel(doc, emptyViewState());
	return { doc, columns, filteredRows: visible, version: 1, isFiltered: false, path: 'parts.csv' };
}

describe('batch operation previews', () => {
	test('an inserted row invalidates both plans and requires a second confirmation', () => {
		const preview = new BatchPreview(source());
		const replace = () => planFindReplace(preview.source.doc, {
			find: 'Bearing', replace: 'Precision bearing', rows: preview.allRows,
			editableColumns: [0, 1], columnIndex: null, caseSensitive: false,
		});
		const dedupe = () => findDuplicateRows(preview.source.doc, {
			columnIndex: 1, keep: 'first', ignoreCaseAndSpace: true,
		});
		assert.equal(replace().writes[0]?.row, 2);
		assert.deepEqual(dedupe(), [3]);
		const inserted = original.replace('Disc', 'Tyre,new\nDisc');
		const next = source(inserted);
		assert.equal(preview.review(next), 'refresh');
		assert.equal(serializeCsv(next.doc), inserted);
		assert.equal(preview.review(next), 'ready');
		assert.equal(replace().writes[0]?.row, 3);
		assert.deepEqual(dedupe(), [4]);
	});

	test('in-place edits, deletions, reordered rows and filter changes invalidate row coordinates', () => {
		const table = source();
		const preview = new BatchPreview(table);
		setCell(table.doc, 2, 0, 'Changed');
		assert.equal(preview.review({ ...table, version: 2 }), 'refresh');
		assert.equal(preview.review(source(original.replace('Disc,quoted\n', ''))), 'refresh');
		assert.deepEqual(preview.allRows, [1, 2]);
		assert.equal(preview.review(source(original.replace('Disc,quoted\nBearing,pending', 'Bearing,pending\nDisc,quoted'))), 'refresh');
		assert.equal(preview.isCurrent({ ...preview.source, filteredRows: [2, 1] }), false);
	});

	test('changing file, schema, filter scope or closing a tab stops the operation', () => {
		const table = source();
		const preview = new BatchPreview(table);
		assert.equal(preview.review(null), 'abort');
		assert.equal(preview.review({ ...table, path: 'other.csv' }), 'abort');
		assert.equal(preview.review({ ...table, isFiltered: true }), 'abort');
		assert.equal(preview.review(source(original.replace('product', 'name'))), 'abort');
		assert.equal(preview.source, table);
	});

	test('shift selection and deletion leave a folded group untouched', () => {
		const { doc } = source();
		const grouped = buildGroups(buildModel(doc, emptyViewState()), 'status');
		assert.ok(grouped);
		const visible = buildGroupedDisplay(grouped.groups, new Set(['pending']))
			.flatMap(item => item.kind === 'row' ? [item.rowIndex] : []);
		assert.deepEqual(rowSpan(visible, 3, 1), [1, 3]);
		assert.deepEqual(rowSpan(visible, 2, 3), [3]);
		deleteRows(doc, rowSpan(visible, 1, 3));
		assert.equal(serializeCsv(doc), 'product,status\nBearing,pending\n');
	});
});

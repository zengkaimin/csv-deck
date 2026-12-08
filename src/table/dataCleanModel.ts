import type { CsvDocument } from '../csv/document.ts';
import { cellValue, columnCount } from '../csv/document.ts';
import type { CellWrite } from './range.ts';

/**
 * Pure data-hygiene algorithms for native CSV tables:
 * - Duplicate row detection (by single column or entire row, first/last keep)
 * - Column whitespace trimming
 * - Batch updating selected rows in one column
 *
 * Kept free of Obsidian imports so every edge case runs directly under Node tests.
 */

export interface DedupeOptions {
	/** Column index to compare, or 'all' to require every column to match. */
	columnIndex: number | 'all';
	/** Keep the first or last occurrence of each duplicate group. */
	keep: 'first' | 'last';
	/** Normalize by trimming and lowercasing before comparing. */
	ignoreCaseAndSpace: boolean;
	/** Optional subset of body row indices (e.g. currently filtered rows). */
	rows?: readonly number[];
}

/**
 * Returns document body row indices (1-based) that should be deleted to remove
 * duplicates while keeping the chosen occurrence.
 */
export function findDuplicateRows(doc: CsvDocument, options: DedupeOptions): number[] {
	const totalCols = columnCount(doc);
	if (doc.rows.length <= 2 || totalCols === 0) return [];

	const candidates: number[] = [];
	if (options.rows) {
		for (const r of options.rows) {
			if (Number.isInteger(r) && r >= 1 && r < doc.rows.length) candidates.push(r);
		}
	} else {
		for (let r = 1; r < doc.rows.length; r++) candidates.push(r);
	}

	const norm = (value: string): string =>
		options.ignoreCaseAndSpace ? value.trim().toLowerCase() : value;

	const keyOf = (rowIndex: number): string => {
		if (options.columnIndex === 'all') {
			const parts: string[] = [];
			for (let c = 0; c < totalCols; c++) parts.push(norm(cellValue(doc, rowIndex, c)));
			return parts.join('\u001f');
		}
		return norm(cellValue(doc, rowIndex, options.columnIndex));
	};

	const toDelete: number[] = [];
	const seen = new Set<string>();

	if (options.keep === 'first') {
		for (const r of candidates) {
			const key = keyOf(r);
			if (seen.has(key)) toDelete.push(r);
			else seen.add(key);
		}
	} else {
		for (let i = candidates.length - 1; i >= 0; i--) {
			const r = candidates[i];
			if (r === undefined) continue;
			const key = keyOf(r);
			if (seen.has(key)) toDelete.push(r);
			else seen.add(key);
		}
		toDelete.sort((a, b) => a - b);
	}

	return toDelete;
}

/** Plans writes to strip leading/trailing whitespace from cells in one file column. */
export function planTrimColumn(
	doc: CsvDocument,
	columnIndex: number,
	rows?: readonly number[],
): CellWrite[] {
	const writes: CellWrite[] = [];
	const targets =
		rows ?? Array.from({ length: Math.max(0, doc.rows.length - 1) }, (_, idx) => idx + 1);
	for (const r of targets) {
		if (!Number.isInteger(r) || r < 1 || r >= doc.rows.length) continue;
		const current = cellValue(doc, r, columnIndex);
		const trimmed = current.trim();
		if (trimmed !== current) {
			writes.push({ row: r, column: columnIndex, value: trimmed });
		}
	}
	return writes;
}

/** Plans writes to assign `value` to `columnIndex` across every specified body row. */
export function planBulkEditColumn(
	doc: CsvDocument,
	rows: readonly number[],
	columnIndex: number,
	value: string,
): CellWrite[] {
	const writes: CellWrite[] = [];
	const seen = new Set<number>();
	for (const r of rows) {
		if (!Number.isInteger(r) || r < 1 || r >= doc.rows.length || seen.has(r)) continue;
		seen.add(r);
		if (cellValue(doc, r, columnIndex) !== value) {
			writes.push({ row: r, column: columnIndex, value });
		}
	}
	return writes;
}

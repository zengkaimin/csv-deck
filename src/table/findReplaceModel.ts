import type { CsvDocument } from '../csv/document.ts';
import { cellValue } from '../csv/document.ts';
import type { CellWrite } from './range.ts';

/**
 * Pure find-and-replace planner over editable CSV cells.
 *
 * Returns exact cell writes and match counts without mutating the document so
 * the caller can preview live counts and apply all changes as a single undo step.
 */
export interface FindReplaceQuery {
	find: string;
	replace: string;
	/** Target column index, or null for all editable columns. */
	columnIndex: number | null;
	caseSensitive: boolean;
	/** Body row indexes to scan (filtered or all). */
	rows: readonly number[];
	/** Editable column indexes available in the document. */
	editableColumns: readonly number[];
}

export interface FindReplacePlan {
	writes: CellWrite[];
	matchCount: number;
	cellCount: number;
}

export function planFindReplace(doc: CsvDocument, query: FindReplaceQuery): FindReplacePlan {
	const needle = query.find;
	if (!needle) return { writes: [], matchCount: 0, cellCount: 0 };

	const cols =
		query.columnIndex !== null
			? query.editableColumns.filter((index) => index === query.columnIndex)
			: query.editableColumns;
	if (cols.length === 0) return { writes: [], matchCount: 0, cellCount: 0 };

	const compareNeedle = query.caseSensitive ? needle : needle.toLowerCase();
	const writes: CellWrite[] = [];
	let matchCount = 0;

	for (const row of query.rows) {
		for (const column of cols) {
			const original = cellValue(doc, row, column);
			if (!original) continue;
			const replaced = replaceOccurrences(original, needle, compareNeedle, query.replace, query.caseSensitive);
			if (replaced.count === 0) continue;
			matchCount += replaced.count;
			writes.push({ row, column, value: replaced.value });
		}
	}

	return { writes, matchCount, cellCount: writes.length };
}

function replaceOccurrences(
	source: string,
	needle: string,
	compareNeedle: string,
	replacement: string,
	caseSensitive: boolean,
): { value: string; count: number } {
	const haystack = caseSensitive ? source : source.toLowerCase();
	let cursor = 0;
	let index = haystack.indexOf(compareNeedle, cursor);
	if (index < 0) return { value: source, count: 0 };

	let out = '';
	let count = 0;
	while (index >= 0) {
		out += source.slice(cursor, index) + replacement;
		count++;
		cursor = index + needle.length;
		index = haystack.indexOf(compareNeedle, cursor);
	}
	out += source.slice(cursor);
	return { value: out, count };
}

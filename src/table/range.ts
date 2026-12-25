import { parseCsv } from '../csv/parse.ts';

/**
 * Rectangles of cells: what a drag or a shift-click selects, what a copy puts
 * on the clipboard and what a paste writes.
 *
 * A range is two cells, the one it started from and the one it reaches to,
 * each named by its row in the file and its column index. The rectangle
 * between them is worked out against the rows and columns on screen *now*,
 * which is what a rectangle on screen means: under a sort, the rows between
 * two cells are the ones displayed between them, not the ones stored between
 * them.
 */

export interface CellRef {
	row: number;
	column: number;
}

/** Whole-row shift selection follows the rendered order, including collapsed groups. */
export function rowSpan(order: readonly number[], anchor: number, to: number): number[] {
	const start = order.indexOf(anchor);
	const end = order.indexOf(to);
	if (end < 0) return [];
	if (start < 0) return [to];
	return order.slice(Math.min(start, end), Math.max(start, end) + 1);
}

/** The rows and columns a range covers, each in the order they are displayed. */
export interface RangeArea {
	rows: number[];
	columns: number[];
	/** Where the rectangle starts, as positions in the display order it came from. */
	top: number;
	left: number;
}

/** The part of a column a paste needs to know: where it is, and whether it can be written. */
export interface PasteColumn {
	index: number;
	computed?: unknown;
}

export interface CellWrite {
	row: number;
	column: number;
	value: string;
}

export interface PastePlan {
	writes: CellWrite[];
	/** The far corner of what was pasted, for the selection to cover afterwards. */
	end: CellRef | null;
	/** Rows and columns of the clipboard that ran past the edge of the table. */
	cutRows: number;
	cutColumns: number;
	/** Cells that landed on a computed column and were left alone. */
	skipped: number;
}

/**
 * The rectangle from `from` to `to`, or null when either is not on screen —
 * filtered out, in a hidden column, or gone.
 */
export function rangeArea(
	order: readonly number[],
	columns: readonly number[],
	from: CellRef,
	to: CellRef,
): RangeArea | null {
	const r1 = order.indexOf(from.row);
	const r2 = from.row === to.row ? r1 : order.indexOf(to.row);
	const c1 = columns.indexOf(from.column);
	const c2 = columns.indexOf(to.column);
	if (r1 < 0 || r2 < 0 || c1 < 0 || c2 < 0) return null;
	const top = Math.min(r1, r2);
	const left = Math.min(c1, c2);
	return {
		rows: order.slice(top, Math.max(r1, r2) + 1),
		columns: columns.slice(left, Math.max(c1, c2) + 1),
		top,
		left,
	};
}

export function cellCount(area: RangeArea): number {
	return area.rows.length * area.columns.length;
}

/**
 * Tab-separated text, the format every spreadsheet puts on the clipboard and
 * reads back from it. A value with a tab, a line break or a quote in it is
 * quoted, the way Excel and Google Sheets do it, so a cell with a newline
 * survives the trip as one cell.
 */
export function toTsv(rows: readonly (readonly string[])[]): string {
	return rows.map((row) => row.map(quoteTsv).join('\t')).join('\n');
}

function quoteTsv(value: string): string {
	return /[\t\n\r"]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * Clipboard text as rows of cells. A trailing line break does not make an
 * extra row, and neither does a blank last line after several.
 *
 * Quotes are read the way a spreadsheet writes them, but only when the whole
 * text is quoted that way. Text that merely contains a quote — `"Quoted" title`
 * copied out of a note — would otherwise lose whatever follows the closing
 * quote, or swallow every tab and line after an opening one, so it is split on
 * tabs and line breaks as it stands instead.
 */
export function parseTsv(text: string): string[][] {
	if (text === '') return [];
	const parsed = parseCsv(text, { delimiter: '\t' });
	const wellQuoted =
		parsed.warnings.length === 0 &&
		parsed.rows.every((row) =>
			row.fields.every((field) => !field.raw.startsWith('"') || field.raw === `"${field.value.replaceAll('"', '""')}"`),
		);
	const rows = wellQuoted
		? parsed.rows.map((row) => row.fields.map((field) => field.value))
		: text
				.replace(/^\uFEFF/, '')
				.replace(/(\r\n|\n|\r)$/, '')
				.split(/\r\n|\n|\r/)
				.map((line) => line.split('\t'));
	const last = rows[rows.length - 1];
	if (rows.length > 1 && last?.length === 1 && last[0] === '') rows.pop();
	return rows;
}

/**
 * What a paste of `block` writes, starting at the top-left of `area`.
 *
 * One value pasted over several cells fills all of them: that is how a column
 * gets the same status in a hundred rows at once. Anything bigger is laid
 * down from the corner at its own size and stops at the edge of the table —
 * the rows and columns past it are counted, not added, because adding them
 * would write rows and columns into the file that nobody asked for. A
 * computed column has no cells of its own, so the part of the paste that
 * lands on one is skipped rather than shifted sideways.
 */
export function planPaste(
	block: readonly (readonly string[])[],
	order: readonly number[],
	columns: readonly PasteColumn[],
	area: RangeArea,
): PastePlan {
	const plan: PastePlan = { writes: [], end: null, cutRows: 0, cutColumns: 0, skipped: 0 };
	const width = block.reduce((max, row) => Math.max(max, row.length), 0);
	if (block.length === 0 || width === 0) return plan;

	const single = block.length === 1 && width === 1;
	const fill = single && cellCount(area) > 1;
	const height = fill ? area.rows.length : Math.min(block.length, order.length - area.top);
	const across = fill ? area.columns.length : Math.min(width, columns.length - area.left);
	if (!fill) {
		plan.cutRows = block.length - height;
		plan.cutColumns = width - across;
	}

	for (let r = 0; r < height; r++) {
		const row = order[area.top + r];
		if (row === undefined) continue;
		for (let c = 0; c < across; c++) {
			const column = columns[area.left + c];
			if (!column) continue;
			if (column.computed) {
				plan.skipped++;
				continue;
			}
			// A short row in a ragged block leaves the cells past its end alone:
			// nothing was pasted there, so nothing is written there.
			const value = fill ? block[0]?.[0] : block[r]?.[c];
			if (value === undefined) continue;
			plan.writes.push({ row, column: column.index, value });
		}
	}

	const lastRow = order[area.top + height - 1];
	const lastColumn = columns[area.left + across - 1];
	if (lastRow !== undefined && lastColumn) plan.end = { row: lastRow, column: lastColumn.index };
	return plan;
}

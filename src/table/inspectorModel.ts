import type { CsvDocument } from '../csv/document.ts';
import type { ResolvedType } from '../csv/types.ts';
import { parseBoolean } from '../csv/types.ts';
import type { FieldFormat } from './richFields.ts';
import type { Column, TableModel } from './viewModel.ts';
import { CELL_ERROR } from './viewModel.ts';
import { columnLabel } from '../i18n.ts';

/**
 * Pure data helpers for the row card inspector.
 *
 * Kept free of Obsidian and DOM imports so the navigation, filtering, and
 * formatting rules stay directly testable under Node, matching `src/table/`.
 */

export interface RowCardField {
	columnIndex: number;
	key: string;
	name: string;
	unnamed: boolean;
	type: ResolvedType;
	value: string;
	computed: boolean;
	formula: string | null;
	error: string | null;
	hiddenInTable: boolean;
	asPill: boolean;
	fieldFormat?: FieldFormat;
}

export interface InspectorPosition {
	/** 0-based index inside `model.visible`, or -1 when the row is hidden by a filter. */
	position: number;
	total: number;
	prev: number | null;
	next: number | null;
	hidden: boolean;
}

export interface CardFilterResult {
	visible: RowCardField[];
	hiddenEmptyCount: number;
}

/** True when `row` refers to an existing body row (header row 0 excluded). */
export function isValidBodyRow(doc: CsvDocument | null, row: number | null): row is number {
	return doc !== null && row !== null && Number.isInteger(row) && row >= 1 && row < doc.rows.length;
}

/**
 * Chooses which row the inspector should show when the visible row list changes.
 *
 * Keeps the current row if it is still visible, otherwise falls back to the
 * active cell's row, and finally to the first visible row.
 */
export function resolveInspectedRow(
	visible: readonly number[],
	current: number | null,
	activeRow: number | null,
): number | null {
	if (current !== null && visible.includes(current)) return current;
	if (activeRow !== null && visible.includes(activeRow)) return activeRow;
	return visible[0] ?? null;
}

/** Where `row` sits in the current visible order, and which rows sit beside it. */
export function inspectorPosition(visible: readonly number[], row: number | null): InspectorPosition {
	const total = visible.length;
	if (row === null || total === 0) {
		return { position: -1, total, prev: null, next: null, hidden: row !== null };
	}

	const position = visible.indexOf(row);
	if (position < 0) {
		const fallback = visible[0] ?? null;
		return { position: -1, total, prev: fallback, next: fallback, hidden: true };
	}

	return {
		position,
		total,
		prev: visible[position - 1] ?? null,
		next: visible[position + 1] ?? null,
		hidden: false,
	};
}

/** Projects every column of one body row into card fields. */
export function buildRowCard(
	model: TableModel,
	row: number,
	hiddenKeys: ReadonlySet<string> = new Set(),
	pillKeys: ReadonlySet<string> = new Set(),
	fieldFormats: Readonly<Record<string, FieldFormat>> = {},
): RowCardField[] {
	return model.columns.map((column: Column) => {
		const value = model.values.text(row, column);
		const computed = column.computed !== undefined;
		const error = computed && value === CELL_ERROR ? model.values.problem(row, column) : null;
		const fieldFormat = fieldFormats[column.key];
		const base: RowCardField = {
			columnIndex: column.index,
			key: column.key,
			name: columnLabel(column),
			unnamed: column.name === '',
			type: column.type,
			value,
			computed,
			formula: column.computed?.source ?? null,
			error,
			hiddenInTable: hiddenKeys.has(column.key),
			asPill: pillKeys.has(column.key),
		};
		if (fieldFormat) base.fieldFormat = fieldFormat;
		return base;
	});
}

/**
 * Headline for a row card: the first line of column 0 when present, otherwise
 * the document row number.
 */
export function primaryRowTitle(fields: readonly RowCardField[], row: number): string {
	const first = fields[0];
	if (first && !first.error) {
		const line = first.value.split('\n')[0]?.trim() ?? '';
		if (line) return line;
	}
	return `Row ${row}`;
}

/** Filters card fields by field-search text and optional hide-empty toggle. */
export function filterRowCardFields(
	fields: readonly RowCardField[],
	query: string,
	hideEmpty: boolean,
): CardFilterResult {
	const needle = query.trim().toLowerCase();
	const visible: RowCardField[] = [];
	let hiddenEmptyCount = 0;

	for (const field of fields) {
		if (needle) {
			const matchName = field.name.toLowerCase().includes(needle);
			const matchValue = field.value.toLowerCase().includes(needle);
			if (!matchName && !matchValue) continue;
		}
		if (hideEmpty && field.value.trim() === '' && !field.error) {
			hiddenEmptyCount++;
			continue;
		}
		visible.push(field);
	}

	return { visible, hiddenEmptyCount };
}

/**
 * Toggles a boolean cell value while preserving the file's spelling convention
 * (`yes`/`no`, `TRUE`/`FALSE`, `1`/`0`, or `true`/`false`).
 */
export function toggleBooleanText(current: string, checked: boolean): string {
	const trimmed = current.trim();
	const lower = trimmed.toLowerCase();
	if (lower === 'yes' || lower === 'no') {
		if (trimmed === trimmed.toUpperCase()) return checked ? 'YES' : 'NO';
		if (trimmed.charAt(0) === trimmed.charAt(0).toUpperCase()) return checked ? 'Yes' : 'No';
		return checked ? 'yes' : 'no';
	}
	if (lower === 'true' || lower === 'false') {
		if (trimmed === trimmed.toUpperCase()) return checked ? 'TRUE' : 'FALSE';
		if (trimmed.charAt(0) === trimmed.charAt(0).toUpperCase()) return checked ? 'True' : 'False';
		return checked ? 'true' : 'false';
	}
	if (parseBoolean(trimmed) !== null) return checked ? 'true' : 'false';
	return checked ? 'true' : 'false';
}

/** Formats all fields of a row as readable key-value text for clipboard copy. */
export function formatRowCardText(fields: readonly RowCardField[]): string {
	return fields
		.map((field) => {
			if (!field.value.includes('\n')) return `${field.name}: ${field.value}`;
			const indented = field.value
				.split('\n')
				.map((line) => `  ${line}`)
				.join('\n');
			return `${field.name}:\n${indented}`;
		})
		.join('\n');
}

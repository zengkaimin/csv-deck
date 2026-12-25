import { columnKey } from '../csv/document.ts';
import { parseFormula, renameReference } from './formula.ts';
import { derivedKey, type Column, type ViewState } from './viewModel.ts';

/** Stored with the text patch, so only a genuine rename moves settings on undo. */
export interface ColumnRename {
	keys: [string, string][];
	reference: { from: string; to: string; duplicate: boolean } | null;
	formulas: Map<string, { before: string; after: string }>;
}

function references(source: string): string[] {
	try {
		return parseFormula(source).references.map(name => name.toLowerCase());
	} catch {
		// Legacy invalid formulas have no evaluable bindings.
		return [];
	}
}

/** Mirror the evaluator's first match. Unrelated derived columns may arrive while the dialog is open. */
export function sameFormulaTargets(source: string, before: readonly Column[], after: readonly Column[]): boolean {
	if (before === after) return true;
	const resolve = (cols: readonly Column[], name: string) => cols.find(col => col.name.trim().toLowerCase() === name);
	return references(source).every(name => {
		const prev = resolve(before, name);
		const next = resolve(after, name);
		return prev?.key === next?.key && prev?.computed?.id === next?.computed?.id;
	});
}

export function planColumnRename(
	headers: string[], index: number, name: string, state: ViewState,
): ColumnRename | null {
	const from = headers[index]?.trim();
	const to = name.trim();
	if (from === undefined) return null;
	const names = [...headers, ...state.derived.map(col => col.name)].map(value => value.trim().toLowerCase());
	// Avoid making a reference point at a different file or formula column.
	if (to && names.some((value, i) => i !== index && value === to.toLowerCase())) return null;
	const after = [...headers];
	after[index] = name;
	const beforeKeys = headers.map((_, i) => columnKey(headers, i));
	const afterKeys = after.map((_, i) => columnKey(after, i));
	const allKeys = [...afterKeys, ...state.derived.map(col => derivedKey(col.id))];
	if (new Set(allKeys).size !== allKeys.length || new Set(beforeKeys).size !== beforeKeys.length) return null;

	// Renaming one of two identical headers also changes the other one's positional key.
	const keys: [string, string][] = [];
	beforeKeys.forEach((key, i) => {
		const next = afterKeys[i];
		if (next !== undefined && key !== next) keys.push([key, next]);
	});
	// A deleted or externally renamed column can still have saved settings. Never
	// merge them into an unrelated column or overwrite them during a rename.
	const occupied = new Set([
		...Object.keys(state.filters), ...Object.keys(state.widths), ...Object.keys(state.types),
		...Object.keys(state.summaries), ...Object.keys(state.fieldFormats), ...Object.keys(state.optionColors),
		...state.hidden, ...state.pills, state.groupBy, state.boardColumn, state.chart?.valueKey, state.chart?.groupKey,
		...state.conditionalRules.map(rule => rule.columnKey),
	]);
	if (keys.some(([, key]) => !beforeKeys.includes(key) && occupied.has(key))) return null;
	// A missing [price] must not silently start reading qty after qty is renamed to price.
	if (from.toLowerCase() !== to.toLowerCase() &&
		state.derived.some(col => references(col.formula).includes(to.toLowerCase()))) return null;
	// Formula lookup uses the first case-insensitive match.
	const reference = names.indexOf(from.toLowerCase()) === index && from !== to
		? { from, to, duplicate: names.lastIndexOf(from.toLowerCase()) !== index }
		: null;
	const formulas: ColumnRename['formulas'] = new Map();
	if (reference) {
		for (const col of state.derived) {
			const after = renameReference(col.formula, from, to);
			if (after === col.formula) continue;
			if (!to || to.includes(']')) return null;
			formulas.set(col.id, { before: col.formula, after });
		}
	}
	return { keys, reference, formulas };
}

/** Apply only the renamed keys. Report references made ambiguous by restoring duplicate headers. */
export function moveColumnSettings(state: ViewState, change: ColumnRename, undo = false): boolean {
	const keys = new Map<string, string>();
	for (const [before, after] of change.keys) keys.set(undo ? after : before, undo ? before : after);
	const move = (key: string) => keys.get(key) ?? key;
	const optional = (key: string | null) => key === null ? null : move(key);
	const remap = <T>(values: Record<string, T>): Record<string, T> =>
		Object.fromEntries(Object.entries(values).map(([key, value]) => [move(key), value]));

	state.filters = remap(state.filters);
	state.widths = remap(state.widths);
	state.types = remap(state.types);
	state.summaries = remap(state.summaries);
	state.fieldFormats = remap(state.fieldFormats);
	state.optionColors = remap(state.optionColors);
	state.hidden = state.hidden.map(move);
	state.pills = state.pills.map(move);
	state.groupBy = optional(state.groupBy);
	state.boardColumn = optional(state.boardColumn);
	if (state.chart) {
		state.chart.groupKey = optional(state.chart.groupKey);
		state.chart.valueKey = optional(state.chart.valueKey);
	}
	for (const rule of state.conditionalRules) rule.columnKey = move(rule.columnKey);
	let ambiguous = false;
	if (change.reference) {
		const { from, to, duplicate } = change.reference;
		for (const col of state.derived) {
			if (undo && duplicate && references(col.formula).includes(from.toLowerCase())) ambiguous = true;
			const saved = change.formulas.get(col.id);
			if (saved && col.formula === (undo ? saved.after : saved.before)) {
				col.formula = undo ? saved.before : saved.after;
			} else {
				// Capture later edits too. With duplicate names even a reference that
				// stays [x] on undo can refer to the *other* x after a redo.
				const original = col.formula;
				col.formula = renameReference(original, undo ? to : from, undo ? from : to);
				change.formulas.set(col.id, undo
					? { before: col.formula, after: original }
					: { before: original, after: col.formula });
			}
		}
	}
	return ambiguous;
}

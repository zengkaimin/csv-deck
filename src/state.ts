import type { ColumnType } from './csv/types.ts';
import { COLUMN_TYPES } from './csv/types.ts';
import type { Summary } from './table/summary.ts';
import { isSummary } from './table/summary.ts';
import type { DerivedColumn, RowDensity, ViewMode, ViewState } from './table/viewModel.ts';
import { emptyViewState } from './table/viewModel.ts';

/**
 * What the plugin remembers about a file, and where it keeps it.
 *
 * Everything persisted — sorting, pinning, column widths, type overrides,
 * hidden fields, pills, grouping, column filters, summaries, and derived
 * formula columns — lives inside the plugin's own `data.json`, keyed by vault
 * path. The CSV itself is never touched for view state, and no sidecar files
 * are ever read or written in the vault.
 *
 * Only the live search box stays session-only in memory.
 */

export interface CsvDeckSettings {
	showRowNumbers: boolean;
	rememberViewState: boolean;
	confirmDestructive: boolean;
	defaultColumnWidth: number;
	preserveQuoteStyle: boolean;
}

export const DEFAULT_SETTINGS: CsvDeckSettings = {
	showRowNumbers: true,
	rememberViewState: true,
	confirmDestructive: true,
	defaultColumnWidth: 160,
	preserveQuoteStyle: true,
};

/**
 * A `ViewState` without the session-only `search` box.
 * Stored per CSV path inside `.obsidian/plugins/csv-deck/data.json`.
 */
export type StoredViewState = Omit<ViewState, 'search'>;

export interface StoredData {
	settings: CsvDeckSettings;
	files: Record<string, StoredViewState>;
}

/** How many files' settings to keep before the oldest are dropped. */
export const FILE_STATE_LIMIT = 200;

export function defaultData(): StoredData {
	return { settings: { ...DEFAULT_SETTINGS }, files: {} };
}

/**
 * Anything read back from `data.json` has been on disk, possibly through a sync
 * conflict, possibly written by an older version. It is parsed rather than
 * trusted: a bad value becomes the default instead of a crash in a view.
 */
export function parseData(raw: unknown): StoredData {
	const data = defaultData();
	if (!isRecord(raw)) return data;

	const settings = raw.settings;
	if (isRecord(settings)) {
		data.settings = {
			showRowNumbers: bool(settings.showRowNumbers, DEFAULT_SETTINGS.showRowNumbers),
			rememberViewState: bool(settings.rememberViewState, DEFAULT_SETTINGS.rememberViewState),
			confirmDestructive: bool(settings.confirmDestructive, DEFAULT_SETTINGS.confirmDestructive),
			defaultColumnWidth: clampWidth(settings.defaultColumnWidth),
			preserveQuoteStyle: bool(settings.preserveQuoteStyle, DEFAULT_SETTINGS.preserveQuoteStyle),
		};
	}

	const files = raw.files;
	if (isRecord(files)) {
		for (const [path, state] of Object.entries(files)) {
			const parsed = parseViewState(state);
			if (!isDefaultState(parsed)) data.files[path] = parsed;
		}
	}

	return data;
}

export function parseViewState(raw: unknown): StoredViewState {
	const state = toStored(emptyViewState());
	if (!isRecord(raw)) return state;

	// An array now, one object before 0.2.0. The old shape is still read, because
	// the alternative is every file somebody had sorted opening unsorted once.
	const sort = raw.sort;
	for (const entry of Array.isArray(sort) ? sort : [sort]) {
		if (!isRecord(entry) || typeof entry.column !== 'number' || entry.column < 0) continue;
		const column = Math.floor(entry.column);
		if (state.sort.some((kept) => kept.column === column)) continue;
		state.sort.push({ column, descending: entry.descending === true });
	}

	if (typeof raw.pinned === 'number' && raw.pinned > 0) state.pinned = Math.floor(raw.pinned);

	if (isRecord(raw.types)) {
		for (const [key, value] of Object.entries(raw.types)) {
			if (isColumnType(value)) state.types[key] = value;
		}
	}

	if (isRecord(raw.widths)) {
		for (const [key, value] of Object.entries(raw.widths)) {
			if (typeof value === 'number' && Number.isFinite(value)) state.widths[key] = clampWidth(value);
		}
	}

	if (isViewMode(raw.viewMode)) state.viewMode = raw.viewMode;
	if (isRowDensity(raw.rowDensity)) state.rowDensity = raw.rowDensity;
	if (Array.isArray(raw.hidden)) state.hidden = uniqueStrings(raw.hidden);
	if (Array.isArray(raw.pills)) state.pills = uniqueStrings(raw.pills);
	if (typeof raw.groupBy === 'string' && raw.groupBy !== '') state.groupBy = raw.groupBy;
	state.derived = parseDerived(raw.derived);
	state.summaries = parseSummaries(raw.summaries);
	state.filters = parseFilters(raw.filters);

	return state;
}

export function toStored(state: ViewState): StoredViewState {
	return {
		sort: state.sort.map((entry) => ({ ...entry })),
		pinned: state.pinned,
		types: { ...state.types },
		widths: { ...state.widths },
		derived: state.derived.map((column) => ({ ...column })),
		summaries: cleanSummaries(state.summaries),
		filters: cleanFilters(state.filters),
		viewMode: state.viewMode,
		rowDensity: state.rowDensity,
		hidden: [...state.hidden],
		pills: [...state.pills],
		groupBy: state.groupBy,
	};
}

/** Keeps formulas, summaries, and column filters when layout persistence is turned off or reset. */
export function nonLayoutStored(state: {
	derived: readonly DerivedColumn[];
	summaries: Record<string, Summary>;
	filters: Record<string, string>;
}): StoredViewState {
	const base = toStored(emptyViewState());
	base.derived = state.derived.map((column) => ({ ...column }));
	base.summaries = cleanSummaries(state.summaries);
	base.filters = cleanFilters(state.filters);
	return base;
}

/** The view state a file opens with, restored from `data.json`. */
export function fromStored(stored: StoredViewState | undefined): ViewState {
	const state = emptyViewState();
	if (!stored) return state;
	return {
		...state,
		sort: stored.sort.map((entry) => ({ ...entry })),
		pinned: stored.pinned,
		types: { ...stored.types },
		widths: { ...stored.widths },
		derived: stored.derived.map((column) => ({ ...column })),
		summaries: { ...stored.summaries },
		filters: { ...stored.filters },
		viewMode: stored.viewMode,
		rowDensity: stored.rowDensity,
		hidden: [...stored.hidden],
		pills: [...stored.pills],
		groupBy: stored.groupBy,
	};
}

/** True when a state says nothing — worth not storing at all. */
export function isDefaultState(state: StoredViewState): boolean {
	return (
		state.sort.length === 0 &&
		state.pinned === 0 &&
		Object.keys(state.types).length === 0 &&
		Object.keys(state.widths).length === 0 &&
		state.derived.length === 0 &&
		Object.keys(state.summaries).length === 0 &&
		Object.keys(state.filters).length === 0 &&
		state.viewMode === 'grid' &&
		state.rowDensity === 'compact' &&
		state.hidden.length === 0 &&
		state.pills.length === 0 &&
		state.groupBy === null
	);
}

/**
 * Drops the oldest entries once there are too many. Insertion order is the age
 * order, because a file's entry is deleted and re-added every time it is
 * written. Layout-only entries are evicted before entries that hold authored
 * derived formulas, so opening many CSVs does not silently drop formulas.
 */
export function pruneFiles(files: Record<string, StoredViewState>, limit = FILE_STATE_LIMIT): void {
	const paths = Object.keys(files);
	let excess = paths.length - limit;
	if (excess <= 0) return;

	for (const path of paths) {
		if (excess <= 0) return;
		if ((files[path]?.derived.length ?? 0) === 0) {
			delete files[path];
			excess--;
		}
	}
	for (const path of Object.keys(files)) {
		if (excess <= 0) return;
		delete files[path];
		excess--;
	}
}

/** Removes entries whose CSV file no longer exists in the vault (e.g. deleted outside Obsidian). */
export function pruneMissingPaths(
	files: Record<string, StoredViewState>,
	exists: (path: string) => boolean,
): boolean {
	let removed = false;
	for (const path of Object.keys(files)) {
		if (!exists(path)) {
			delete files[path];
			removed = true;
		}
	}
	return removed;
}

/** Follows a file that was renamed or moved, so its settings do not silently reset. */
export function renamePath(files: Record<string, StoredViewState>, from: string, to: string): boolean {
	const state = files[from];
	if (!state) return false;
	delete files[from];
	files[to] = state;
	return true;
}

export const MIN_COLUMN_WIDTH = 60;
export const MAX_COLUMN_WIDTH = 900;

export function clampWidth(value: unknown): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_SETTINGS.defaultColumnWidth;
	return Math.round(Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, value)));
}

function isColumnType(value: unknown): value is ColumnType {
	return typeof value === 'string' && (COLUMN_TYPES as readonly string[]).includes(value);
}

function isViewMode(value: unknown): value is ViewMode {
	return value === 'grid' || value === 'gallery';
}

function isRowDensity(value: unknown): value is RowDensity {
	return value === 'compact' || value === 'medium' || value === 'tall' || value === 'extra';
}

function uniqueStrings(items: unknown[]): string[] {
	const seen = new Set<string>();
	const out: string[] = [];
	for (const item of items) {
		if (typeof item !== 'string' || item === '' || seen.has(item)) continue;
		seen.add(item);
		out.push(item);
	}
	return out;
}

const MAX_DERIVED = 32;
const MAX_NAME = 200;
const MAX_FORMULA = 2000;
const MAX_FILTERS = 64;
const MAX_FILTER = 500;

function parseDerived(raw: unknown): DerivedColumn[] {
	const out: DerivedColumn[] = [];
	if (!Array.isArray(raw)) return out;
	for (const entry of raw) {
		if (!isRecord(entry)) continue;
		const { id, name, formula } = entry;
		if (typeof id !== 'string' || !id || typeof name !== 'string' || typeof formula !== 'string') continue;
		if (out.some((kept) => kept.id === id)) continue;
		out.push({ id, name: name.slice(0, MAX_NAME), formula: formula.slice(0, MAX_FORMULA) });
		if (out.length >= MAX_DERIVED) break;
	}
	return out;
}

function parseSummaries(raw: unknown): Record<string, Summary> {
	const out: Record<string, Summary> = {};
	if (!isRecord(raw)) return out;
	for (const [key, value] of Object.entries(raw)) {
		if (isSummary(value) && value !== 'none') out[key] = value;
	}
	return out;
}

function parseFilters(raw: unknown): Record<string, string> {
	const out: Record<string, string> = {};
	if (!isRecord(raw)) return out;
	for (const [key, value] of Object.entries(raw)) {
		if (typeof value !== 'string' || value.trim() === '') continue;
		if (Object.keys(out).length >= MAX_FILTERS) break;
		out[key] = value.slice(0, MAX_FILTER);
	}
	return out;
}

function cleanFilters(filters: Record<string, string>): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(filters)) {
		if (value.trim() !== '') out[key] = value;
	}
	return out;
}

function cleanSummaries(summaries: Record<string, Summary>): Record<string, Summary> {
	const out: Record<string, Summary> = {};
	for (const [key, value] of Object.entries(summaries)) {
		if (value !== 'none') out[key] = value;
	}
	return out;
}

function bool(value: unknown, fallback: boolean): boolean {
	return typeof value === 'boolean' ? value : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

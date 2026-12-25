import type { ColumnType } from './csv/types.ts';
import { COLUMN_TYPES } from './csv/types.ts';
import type { ChartConfig, ChartMetric, ChartSort, ChartType } from './table/chartModel.ts';
import { CHART_METRICS, CHART_SORTS, CHART_TYPES } from './table/chartModel.ts';
import type { ConditionalRule, FieldFormat } from './table/richFields.ts';
import { isFieldFormatKind, isFilterOperator } from './table/richFields.ts';
import type { Summary } from './table/summary.ts';
import { isSummary } from './table/summary.ts';
import { PILL_TONES } from './table/viewHelpers.ts';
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

/** A tab owns its edits, not every setting it happened to read on open. */
export function changedSettings(previous: StoredViewState, next: StoredViewState): Partial<StoredViewState> {
	const changes: Partial<StoredViewState> = {};
	for (const key of Object.keys(next) as (keyof StoredViewState)[]) {
		if (!sameJson(previous[key], next[key])) Object.assign(changes, { [key]: next[key] });
	}
	return changes;
}

/** Apply shared settings without moving another tab off its current surface or changing its search. */
export function receiveSettings(state: ViewState, changes: Partial<StoredViewState>): boolean {
	const shared = { ...changes };
	delete shared.viewMode;
	if (!Object.keys(shared).length) return false;
	const copy = fromStored({ ...toStored(state), ...shared });
	for (const key of Object.keys(shared) as (keyof StoredViewState)[]) {
		Object.assign(state, { [key]: copy[key] });
	}
	return true;
}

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
	if (typeof raw.boardColumn === 'string' && raw.boardColumn !== '') state.boardColumn = raw.boardColumn;
	state.chart = parseChartConfig(raw.chart);
	if (isRowDensity(raw.rowDensity)) state.rowDensity = raw.rowDensity;
	if (Array.isArray(raw.hidden)) state.hidden = uniqueStrings(raw.hidden);
	if (Array.isArray(raw.pills)) state.pills = uniqueStrings(raw.pills);
	if (typeof raw.groupBy === 'string' && raw.groupBy !== '') state.groupBy = raw.groupBy;
	state.derived = parseDerived(raw.derived);
	state.summaries = parseSummaries(raw.summaries);
	state.filters = parseFilters(raw.filters);
	state.fieldFormats = parseFieldFormats(raw.fieldFormats);
	state.optionColors = parseOptionColors(raw.optionColors);
	state.conditionalRules = parseConditionalRules(raw.conditionalRules);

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
		boardColumn: state.boardColumn,
		chart: state.chart ? { ...state.chart } : null,
		rowDensity: state.rowDensity,
		hidden: [...state.hidden],
		pills: [...state.pills],
		groupBy: state.groupBy,
		fieldFormats: cloneFieldFormats(state.fieldFormats),
		optionColors: cloneOptionColors(state.optionColors),
		conditionalRules: state.conditionalRules.map((rule) => ({ ...rule })),
	};
}

/** Keeps formulas, summaries, filters, and rich schema rules when layout persistence is off or reset. */
export function nonLayoutStored(state: {
	derived: readonly DerivedColumn[];
	summaries: Record<string, Summary>;
	filters: Record<string, string>;
	fieldFormats?: Record<string, FieldFormat>;
	optionColors?: Record<string, Record<string, number>>;
	conditionalRules?: readonly ConditionalRule[];
}): StoredViewState {
	const base = toStored(emptyViewState());
	base.derived = state.derived.map((column) => ({ ...column }));
	base.summaries = cleanSummaries(state.summaries);
	base.filters = cleanFilters(state.filters);
	if (state.fieldFormats) base.fieldFormats = cloneFieldFormats(state.fieldFormats);
	if (state.optionColors) base.optionColors = cloneOptionColors(state.optionColors);
	if (state.conditionalRules) base.conditionalRules = state.conditionalRules.map((rule) => ({ ...rule }));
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
		boardColumn: stored.boardColumn,
		chart: stored.chart ? { ...stored.chart } : null,
		rowDensity: stored.rowDensity,
		hidden: [...stored.hidden],
		pills: [...stored.pills],
		groupBy: stored.groupBy,
		fieldFormats: cloneFieldFormats(stored.fieldFormats),
		optionColors: cloneOptionColors(stored.optionColors),
		conditionalRules: stored.conditionalRules.map((rule) => ({ ...rule })),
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
		state.boardColumn === null &&
		state.chart === null &&
		state.rowDensity === 'compact' &&
		state.hidden.length === 0 &&
		state.pills.length === 0 &&
		state.groupBy === null &&
		Object.keys(state.fieldFormats).length === 0 &&
		Object.keys(state.optionColors).length === 0 &&
		state.conditionalRules.length === 0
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
		const entry = files[path];
		const hasAuthored =
			(entry?.derived.length ?? 0) > 0 ||
			(entry?.conditionalRules.length ?? 0) > 0 ||
			Object.keys(entry?.fieldFormats ?? {}).length > 0;
		if (!hasAuthored) {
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

export interface MergeExternalResult {
	data: StoredData;
	settingsChanged: boolean;
	changedPaths: Set<string>;
}

/**
 * Merges a freshly loaded `data.json` (e.g. written by Obsidian Sync or iCloud
 * from another device) with any in-flight local edits that have not flushed
 * yet, and reports which settings or CSV paths actually changed.
 */
export function mergeExternalData(
	current: StoredData,
	incoming: StoredData,
	dirtySettings: boolean,
	dirtyPaths: ReadonlySet<string>,
): MergeExternalResult {
	const nextSettings: CsvDeckSettings = dirtySettings ? { ...current.settings } : { ...incoming.settings };
	const settingsChanged = !sameJson(current.settings, nextSettings);

	const nextFiles: Record<string, StoredViewState> = { ...incoming.files };
	for (const path of dirtyPaths) {
		const local = current.files[path];
		if (local !== undefined) {
			nextFiles[path] = local;
		} else {
			delete nextFiles[path];
		}
	}

	const changedPaths = new Set<string>();
	const allPaths = new Set([...Object.keys(current.files), ...Object.keys(nextFiles)]);
	for (const path of allPaths) {
		if (!sameJson(current.files[path], nextFiles[path])) {
			changedPaths.add(path);
		}
	}

	return {
		data: { settings: nextSettings, files: nextFiles },
		settingsChanged,
		changedPaths,
	};
}

function sameJson(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	return JSON.stringify(a) === JSON.stringify(b);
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
	return value === 'grid' || value === 'gallery' || value === 'board' || value === 'chart';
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

const MAX_RULES = 32;

function parseChartConfig(raw: unknown): ChartConfig | null {
	if (!isRecord(raw)) return null;
	const groupKey = typeof raw.groupKey === 'string' && raw.groupKey !== '' ? raw.groupKey : null;
	const valueKey = typeof raw.valueKey === 'string' && raw.valueKey !== '' ? raw.valueKey : null;
	const metric: ChartMetric =
		typeof raw.metric === 'string' && (CHART_METRICS as readonly string[]).includes(raw.metric)
			? (raw.metric as ChartMetric)
			: 'count';
	const chartType: ChartType =
		typeof raw.chartType === 'string' && (CHART_TYPES as readonly string[]).includes(raw.chartType)
			? (raw.chartType as ChartType)
			: 'bar';
	const sort: ChartSort =
		typeof raw.sort === 'string' && (CHART_SORTS as readonly string[]).includes(raw.sort)
			? (raw.sort as ChartSort)
			: 'value-desc';
	if (groupKey === null && valueKey === null && metric === 'count' && chartType === 'bar' && sort === 'value-desc') {
		return null;
	}
	return { groupKey, metric, valueKey, chartType, sort };
}

function parseFieldFormats(raw: unknown): Record<string, FieldFormat> {
	const out: Record<string, FieldFormat> = {};
	if (!isRecord(raw)) return out;
	for (const [key, value] of Object.entries(raw)) {
		if (!key || !isRecord(value) || !isFieldFormatKind(value.kind)) continue;
		const format: FieldFormat = { kind: value.kind };
		if (value.kind === 'currency' && typeof value.symbol === 'string' && value.symbol.trim()) {
			format.symbol = value.symbol.trim().slice(0, 6);
		}
		out[key] = format;
	}
	return out;
}

function cloneFieldFormats(formats: Record<string, FieldFormat>): Record<string, FieldFormat> {
	const out: Record<string, FieldFormat> = {};
	for (const [key, format] of Object.entries(formats)) {
		out[key] = format.symbol ? { kind: format.kind, symbol: format.symbol } : { kind: format.kind };
	}
	return out;
}

function parseOptionColors(raw: unknown): Record<string, Record<string, number>> {
	const out: Record<string, Record<string, number>> = {};
	if (!isRecord(raw)) return out;
	for (const [colKey, map] of Object.entries(raw)) {
		if (!colKey || !isRecord(map)) continue;
		const clean: Record<string, number> = {};
		for (const [optKey, tone] of Object.entries(map)) {
			if (!optKey || typeof tone !== 'number' || !Number.isInteger(tone) || tone < 0 || tone >= PILL_TONES) continue;
			clean[optKey.toLowerCase()] = tone;
		}
		if (Object.keys(clean).length > 0) out[colKey] = clean;
	}
	return out;
}

function cloneOptionColors(colors: Record<string, Record<string, number>>): Record<string, Record<string, number>> {
	const out: Record<string, Record<string, number>> = {};
	for (const [colKey, map] of Object.entries(colors)) {
		if (Object.keys(map).length > 0) out[colKey] = { ...map };
	}
	return out;
}

function parseConditionalRules(raw: unknown): ConditionalRule[] {
	const out: ConditionalRule[] = [];
	if (!Array.isArray(raw)) return out;
	for (const entry of raw) {
		if (!isRecord(entry)) continue;
		const { id, columnKey, operator, value, tone, scope } = entry;
		if (
			typeof id !== 'string' ||
			!id ||
			typeof columnKey !== 'string' ||
			!columnKey ||
			!isFilterOperator(operator) ||
			typeof value !== 'string' ||
			typeof tone !== 'number' ||
			!Number.isInteger(tone) ||
			tone < 0 ||
			tone >= PILL_TONES
		) {
			continue;
		}
		if (out.some((kept) => kept.id === id)) continue;
		out.push({
			id: id.slice(0, 64),
			columnKey,
			operator,
			value: value.slice(0, 200),
			tone,
			scope: scope === 'row' ? 'row' : 'cell',
		});
		if (out.length >= MAX_RULES) break;
	}
	return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

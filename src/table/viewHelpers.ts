import { comparator, parseNumber } from '../csv/types.ts';
import type { Column, RowDensity, TableModel } from './viewModel.ts';

/**
 * Pure helpers for Airtable-style reading views: row densities, colour pills,
 * search highlighting, row grouping, and link detection.
 *
 * Kept free of Obsidian/DOM imports so every edge case runs under `node --test`.
 */

export interface DensitySpec {
	id: RowDensity;
	label: string;
	lines: number;
	desktopHeight: number;
	mobileHeight: number;
}

const COMPACT_DENSITY: DensitySpec = {
	id: 'compact',
	label: 'Short (1 line)',
	lines: 1,
	desktopHeight: 36,
	mobileHeight: 42,
};

export const ROW_DENSITIES: readonly DensitySpec[] = [
	COMPACT_DENSITY,
	{ id: 'medium', label: 'Medium (2 lines)', lines: 2, desktopHeight: 58, mobileHeight: 66 },
	{ id: 'tall', label: 'Tall (4 lines)', lines: 4, desktopHeight: 92, mobileHeight: 100 },
	{ id: 'extra', label: 'Extra tall (6 lines)', lines: 6, desktopHeight: 128, mobileHeight: 138 },
];

export function densitySpec(density: RowDensity): DensitySpec {
	return ROW_DENSITIES.find((item) => item.id === density) ?? COMPACT_DENSITY;
}

/** Number of pastel/muted pill tones styled in `styles.css`. */
export const PILL_TONES = 8;

/**
 * Deterministic colour slot (0..PILL_TONES-1) for a categorical value.
 * Case- and whitespace-insensitive so `"Done"` and `"done "` share a colour.
 */
export function pillTone(value: string): number {
	const normalised = value.trim().toLowerCase();
	let hash = 2166136261;
	for (let i = 0; i < normalised.length; i++) {
		hash ^= normalised.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0) % PILL_TONES;
}

export interface HighlightPart {
	text: string;
	match: boolean;
}

/** Splits `text` into plain and matched runs for case-insensitive highlighting. */
export function splitHighlight(text: string, query: string): HighlightPart[] {
	const needle = query.trim().toLowerCase();
	if (!needle || !text) return text ? [{ text, match: false }] : [];

	const lower = text.toLowerCase();
	const parts: HighlightPart[] = [];
	let cursor = 0;

	while (cursor < text.length) {
		const hit = lower.indexOf(needle, cursor);
		if (hit < 0) {
			parts.push({ text: text.slice(cursor), match: false });
			break;
		}
		if (hit > cursor) {
			parts.push({ text: text.slice(cursor, hit), match: false });
		}
		parts.push({ text: text.slice(hit, hit + needle.length), match: true });
		cursor = hit + needle.length;
	}

	return parts;
}

export function visibleColumnsOf(columns: readonly Column[], hidden: readonly string[]): Column[] {
	if (hidden.length === 0) return [...columns];
	const set = new Set(hidden);
	return columns.filter((column) => !set.has(column.key));
}

export interface RowGroup {
	/** Stable group key (exact trimmed value, or empty string for blank values). */
	key: string;
	/** Display label shown in the group header. */
	label: string;
	empty: boolean;
	/** Document row indexes belonging to this group, preserving visible order. */
	rows: number[];
}

export type DisplayItem =
	| { kind: 'group'; group: RowGroup; collapsed: boolean }
	| { kind: 'row'; rowIndex: number };

/**
 * Groups `model.visible` rows by the column identified by `groupByKey`.
 *
 * Groups are ordered by the column's own type comparator (numbers numerically,
 * dates chronologically, text naturally) with blank values placed last, while
 * rows inside each group preserve whatever sort order `model.visible` has.
 */
export function buildGroups(model: TableModel, groupByKey: string | null): { column: Column; groups: RowGroup[] } | null {
	if (!groupByKey) return null;
	const column = model.columns.find((candidate) => candidate.key === groupByKey);
	if (!column) return null;

	const map = new Map<string, RowGroup>();
	for (const rowIndex of model.visible) {
		const raw = model.values.text(rowIndex, column).trim();
		const existing = map.get(raw);
		if (existing) {
			existing.rows.push(rowIndex);
		} else {
			map.set(raw, {
				key: raw,
				label: raw || 'Empty',
				empty: raw === '',
				rows: [rowIndex],
			});
		}
	}

	const compare = comparator(column.type, false);
	const groups = [...map.values()].sort((a, b) => compare(a.key, b.key));
	return { column, groups };
}

/** Flattens groups into a single virtualisable item list for the table grid. */
export function buildGroupedDisplay(groups: readonly RowGroup[], collapsed: ReadonlySet<string>): DisplayItem[] {
	const items: DisplayItem[] = [];
	for (const group of groups) {
		const isCollapsed = collapsed.has(group.key);
		items.push({ kind: 'group', group, collapsed: isCollapsed });
		if (!isCollapsed) {
			for (const rowIndex of group.rows) {
				items.push({ kind: 'row', rowIndex });
			}
		}
	}
	return items;
}

/** Rows per block of the virtualised window. */
export const WINDOW_CHUNK = 16;

/**
 * How tall a viewport to fill with rows, given the scroll container's height
 * and the height of the window it is in.
 *
 * A pane that has not been laid out yet — as when the plugin is enabled with a
 * file already open — is as tall as its content, and taking that at its word
 * renders every row of the file. No pane shows more than its window does.
 */
export function viewportHeight(clientHeight: number, windowHeight: number, floor = 400): number {
	return Math.max(Math.min(clientHeight, windowHeight), floor);
}

/**
 * The display positions to render, `first` inclusive to `last` exclusive.
 *
 * The rows on screen plus `overscan` either side, starting on a whole block of
 * `chunk` rows and a fixed number of blocks long. That is what makes most
 * scroll events cost nothing: the window only moves when the top of it crosses
 * a block boundary, once every `chunk` rows, and a scroll of a few pixels lands
 * on the same window and leaves the body as it is.
 */
export function rowWindow(
	scrollTop: number,
	viewport: number,
	headHeight: number,
	rowHeight: number,
	total: number,
	overscan: number,
	chunk = WINDOW_CHUNK,
): { first: number; last: number } {
	const top = Math.floor(scrollTop / rowHeight);
	const onScreen = Math.ceil(Math.max(0, viewport - headHeight) / rowHeight) + 1;
	const first = Math.min(total, Math.max(0, Math.floor((top - overscan) / chunk) * chunk));
	// One block more than the rows it has to cover, for the up to `chunk - 1`
	// rows that rounding `first` down to a block put in front of them.
	const span = Math.ceil((onScreen + 2 * overscan) / chunk) * chunk + chunk;
	return { first, last: Math.min(total, first + span) };
}

export interface ExtractedLink {
	kind: 'url' | 'wikilink';
	label: string;
	target: string;
}

const LINK_PATTERN = /\[\[([^[\]|]+)(?:\|([^[\]]+))?\]\]|https?:\/\/[^\s<>"'`)\]]+/g;

/** Finds unique web URLs and Obsidian `[[wikilinks]]` inside a cell value. */
export function extractLinks(value: string): ExtractedLink[] {
	if (!value) return [];
	const seen = new Set<string>();
	const links: ExtractedLink[] = [];

	for (const match of value.matchAll(LINK_PATTERN)) {
		const wikiTarget = match[1]?.trim();
		if (wikiTarget) {
			const id = `wiki:${wikiTarget}`;
			if (seen.has(id)) continue;
			seen.add(id);
			const alias = match[2]?.trim();
			links.push({ kind: 'wikilink', label: alias || wikiTarget, target: wikiTarget });
			continue;
		}

		// Strip common trailing punctuation from bare URLs in prose.
		const url = match[0].replace(/[.,;:!?]+$/, '');
		const id = `url:${url}`;
		if (!url || seen.has(id)) continue;
		seen.add(id);
		links.push({ kind: 'url', label: shortenUrl(url), target: url });
	}

	return links;
}

export function shortenUrl(url: string): string {
	try {
		const parsed = new URL(url);
		const path = parsed.pathname === '/' ? '' : parsed.pathname;
		const compact = `${parsed.host}${path}`;
		return compact.length > 48 ? `${compact.slice(0, 47)}…` : compact;
	} catch {
		return url.length > 48 ? `${url.slice(0, 47)}…` : url;
	}
}

export interface SelectionStats {
	cells: number;
	nonEmpty: number;
	numericCount: number;
	sum: number;
	average: number | null;
}

/** Live numeric & fill stats for a multi-cell range selection. */
export function summarizeSelection(values: readonly string[]): SelectionStats {
	let nonEmpty = 0;
	let numericCount = 0;
	let sum = 0;

	for (const raw of values) {
		const trimmed = raw.trim();
		if (trimmed === '') continue;
		nonEmpty++;
		const num = parseNumber(trimmed);
		if (num !== null) {
			numericCount++;
			sum += num;
		}
	}

	const roundedSum = roundStat(sum);
	return {
		cells: values.length,
		nonEmpty,
		numericCount,
		sum: roundedSum,
		average: numericCount > 0 ? roundStat(sum / numericCount) : null,
	};
}

function roundStat(value: number): number {
	return Math.round(value * 1e6) / 1e6;
}

/**
 * Estimates a comfortable pixel width for a column from its header and visible
 * sample values, counting CJK glyphs as roughly twice the width of ASCII.
 */
export function autoFitColumnWidth(
	header: string,
	samples: readonly string[],
	isPill = false,
	min = 76,
	max = 460,
): number {
	// Header includes padding + sort arrow / icon breathing room.
	let best = visualWidth(header) * 8.2 + 44;

	const limit = Math.min(samples.length, 200);
	for (let i = 0; i < limit; i++) {
		const raw = samples[i];
		if (!raw) continue;
		const firstLine = raw.split('\n')[0] ?? raw;
		const extra = isPill ? 38 : 24;
		const width = visualWidth(firstLine) * 7.6 + extra;
		if (width > best) best = width;
	}

	return Math.round(Math.max(min, Math.min(max, best)));
}

function visualWidth(text: string): number {
	let units = 0;
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i);
		// CJK Unified Ideographs, Hiragana, Katakana, Hangul, Fullwidth forms
		if (
			(code >= 0x2e80 && code <= 0x9fff) ||
			(code >= 0xac00 && code <= 0xd7af) ||
			(code >= 0xf900 && code <= 0xfaff) ||
			(code >= 0xff00 && code <= 0xffef)
		) {
			units += 1.85;
		} else {
			units += 1;
		}
	}
	return units;
}

/**
 * Chooses the most sensible column to drive Kanban Board lanes when none has
 * been picked explicitly in the current session.
 */
export function pickBoardColumn(
	model: TableModel,
	pillKeys: ReadonlySet<string>,
	preferredKey: string | null,
): Column | null {
	if (model.columns.length === 0) return null;
	if (preferredKey) {
		const match = model.columns.find((column) => column.key === preferredKey);
		if (match) return match;
	}

	const editable = model.columns.filter((column) => !column.computed);
	const pillCol = editable.find((column) => pillKeys.has(column.key));
	if (pillCol) return pillCol;

	// Prefer a categorical text column with 2..12 distinct non-empty values.
	let bestCandidate: Column | null = null;
	let bestScore = Infinity;
	const sampleLimit = Math.min(model.visible.length, 300);

	for (const column of editable) {
		if (column.type === 'number' || column.type === 'date') continue;
		const distinct = new Set<string>();
		for (let i = 0; i < sampleLimit; i++) {
			const row = model.visible[i];
			if (row === undefined) continue;
			const val = model.values.text(row, column).trim();
			if (val !== '') distinct.add(val);
			if (distinct.size > 15) break;
		}
		if (distinct.size >= 2 && distinct.size <= 12 && distinct.size < bestScore) {
			bestScore = distinct.size;
			bestCandidate = column;
		}
	}

	return bestCandidate ?? editable[0] ?? model.columns[0] ?? null;
}

export type WikilinkRun =
	| { kind: 'text'; text: string }
	| { kind: 'wikilink'; raw: string; target: string; label: string };

/** Splits cell text into alternating plain text and `[[wikilink]]` segments. */
export function splitWikilinkRuns(text: string): WikilinkRun[] {
	if (!text.includes('[[')) return text ? [{ kind: 'text', text }] : [];
	const runs: WikilinkRun[] = [];
	const pattern = /\[\[([^\]|]+?)(?:\|([^\]]+))?\]\]/g;
	let cursor = 0;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text)) !== null) {
		const target = match[1]?.trim() ?? '';
		if (!target) continue;
		if (match.index > cursor) {
			runs.push({ kind: 'text', text: text.slice(cursor, match.index) });
		}
		const label = match[2]?.trim() || target;
		runs.push({ kind: 'wikilink', raw: match[0], target, label });
		cursor = match.index + match[0].length;
	}
	if (cursor < text.length) {
		runs.push({ kind: 'text', text: text.slice(cursor) });
	}
	return runs;
}

/**
 * Detects an unfinished `[[query` immediately before the cursor position so
 * editors can offer live Vault note autocomplete.
 */
export function activeWikilinkQuery(text: string, cursor: number): { start: number; query: string } | null {
	const before = text.slice(0, Math.max(0, Math.min(cursor, text.length)));
	const open = before.lastIndexOf('[[');
	if (open < 0) return null;
	const after = before.slice(open + 2);
	if (after.includes(']]') || after.includes('\n') || after.includes('[')) return null;
	return { start: open, query: after };
}

export interface NoteCandidate {
	basename: string;
	path: string;
}

/** Ranks Vault notes for `[[` autocomplete: exact/prefix basename first, then substring, then path. */
export function matchNoteFiles<T extends NoteCandidate>(files: readonly T[], query: string, limit = 24): T[] {
	const needle = query.trim().toLowerCase();
	if (!needle) return files.slice(0, limit);

	const exact: T[] = [];
	const prefix: T[] = [];
	const baseContains: T[] = [];
	const pathContains: T[] = [];

	for (const file of files) {
		const base = file.basename.toLowerCase();
		if (base === needle) exact.push(file);
		else if (base.startsWith(needle)) prefix.push(file);
		else if (base.includes(needle)) baseContains.push(file);
		else if (file.path.toLowerCase().includes(needle)) pathContains.push(file);
	}

	return [...exact, ...prefix, ...baseContains, ...pathContains].slice(0, limit);
}

/** Extracts a `[[wikilink]]` when a note is dragged from Obsidian's File Explorer. */
export function wikilinkFromDropText(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	if (/^\[\[[^\]]+\]\]$/.test(trimmed)) return trimmed;
	if (trimmed.startsWith('obsidian://open')) {
		try {
			const url = new URL(trimmed);
			const fileParam = url.searchParams.get('file');
			if (fileParam) {
				const decoded = decodeURIComponent(fileParam);
				const base = decoded.split('/').pop() ?? decoded;
				const clean = base.replace(/\.md$/i, '').trim();
				if (clean) return `[[${clean}]]`;
			}
		} catch {
			return null;
		}
	}
	return null;
}

export interface ImageRef {
	kind: 'url' | 'vault';
	target: string;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;

/** Recognizes direct image URLs or Obsidian `![[image.png]]` / `[[image.png]]` references. */
export function detectImageRef(value: string): ImageRef | null {
	const trimmed = value.trim();
	if (!trimmed) return null;

	const embedMatch = /^!?\[\[([^\]|]+?)(?:\|[^\]]*)?\]\]$/.exec(trimmed);
	if (embedMatch?.[1]) {
		const target = embedMatch[1].trim();
		if (IMAGE_EXT_RE.test(target)) return { kind: 'vault', target };
		return null;
	}

	if (/^https?:\/\/\S+$/i.test(trimmed)) {
		try {
			const parsed = new URL(trimmed);
			if (IMAGE_EXT_RE.test(parsed.pathname)) return { kind: 'url', target: trimmed };
		} catch {
			return null;
		}
	}
	return null;
}

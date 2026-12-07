/**
 * What a column is made of, and therefore how it sorts.
 *
 * The vault this was written for has a column reading `1 - Pending search`,
 * `2 - Not found`, `3 - Done` — which sorts correctly as text only because
 * somebody numbered it by hand. A bare `9` and `10` do not. Hence per-column
 * inference, and a manual override for when it guesses wrong.
 */

export const COLUMN_TYPES = ['auto', 'text', 'number', 'date', 'boolean'] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];
/** What inference can actually return — `auto` is a request, not an answer. */
export type ResolvedType = Exclude<ColumnType, 'auto'>;

/**
 * Plain numbers only: an optional sign, digits, one decimal point, an exponent.
 *
 * No thousands separators and no currency symbols, deliberately. `1.234` is
 * either one-point-two-three-four or one thousand two hundred thirty-four
 * depending on where you live, and a sort order that depends on a guess about
 * the author's locale is worse than one that sorts it as text.
 */
const NUMBER = /^[+-]?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/;

/** ISO 8601 dates, with or without a time, and `DD.MM.YYYY`. No slash formats — see below. */
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})([T ](\d{2}):(\d{2})(:(\d{2}))?)?/;
const DOTTED_DATE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;

const TRUE_VALUES = new Set(['true', 'yes', 'y']);
const FALSE_VALUES = new Set(['false', 'no', 'n']);

export function parseNumber(value: string): number | null {
	const text = value.trim();
	if (!NUMBER.test(text)) return null;
	const parsed = Number(text);
	return Number.isFinite(parsed) ? parsed : null;
}

/**
 * A sortable instant, or null.
 *
 * `01/02/2026` is deliberately not a date here. It is 1 February in most of the
 * world and 2 January in the United States, the file says nothing about which,
 * and getting it wrong reorders the column silently.
 */
export function parseDate(value: string): number | null {
	const text = value.trim();

	const dotted = DOTTED_DATE.exec(text);
	if (dotted) {
		const [, day, month, year] = dotted;
		return utc(Number(year), Number(month), Number(day), 0, 0, 0);
	}

	const iso = ISO_DATE.exec(text);
	if (!iso) return null;
	const [, year, month, day, , hour, minute, , second] = iso;
	return utc(
		Number(year),
		Number(month),
		Number(day),
		hour ? Number(hour) : 0,
		minute ? Number(minute) : 0,
		second ? Number(second) : 0,
	);
}

function utc(year: number, month: number, day: number, hour: number, minute: number, second: number): number | null {
	if (month < 1 || month > 12 || day < 1 || day > 31) return null;
	const time = Date.UTC(year, month - 1, day, hour, minute, second);
	return Number.isFinite(time) ? time : null;
}

export function parseBoolean(value: string): boolean | null {
	const text = value.trim().toLowerCase();
	if (TRUE_VALUES.has(text)) return true;
	if (FALSE_VALUES.has(text)) return false;
	return null;
}

/**
 * The type a column's values agree on, ignoring empty cells.
 *
 * Nine tenths is the bar rather than all of them, so one `n/a` in a year column
 * does not turn it back into text. Below that it is text: a column that is half
 * numbers sorts more predictably as strings than as numbers-with-exceptions.
 */
export function inferColumnType(values: readonly string[], sampleSize = 200): ResolvedType {
	let seen = 0;
	let numbers = 0;
	let dates = 0;
	let booleans = 0;

	for (const value of values) {
		if (value.trim() === '') continue;
		seen++;
		if (parseNumber(value) !== null) numbers++;
		if (parseDate(value) !== null) dates++;
		if (parseBoolean(value) !== null) booleans++;
		if (seen >= sampleSize) break;
	}

	if (seen === 0) return 'text';
	const threshold = seen * 0.9;
	// Dates before numbers: `2026` parses as both, and a column of years is
	// still a column of numbers, but `2026-08-11` is only ever a date.
	if (dates >= threshold && numbers < threshold) return 'date';
	if (numbers >= threshold) return 'number';
	if (booleans >= threshold) return 'boolean';
	return 'text';
}

export type Comparator = (a: string, b: string) => number;

/**
 * The same ordering as `comparator`, over row indexes, with each cell parsed
 * once rather than on every comparison.
 *
 * A sort of n rows makes about n·log n comparisons, and `comparator` parses
 * both sides of every one of them — for a number or date column that is a
 * regular expression per cell per comparison. Here every value is read and
 * parsed once, and text is ranked once over its distinct values, so a
 * comparison is two array reads. The verdicts are exactly the comparator's:
 * empty cells sink in both directions, values that do not fit the type sort
 * after the ones that do, and text breaks collator ties by code unit.
 */
export function preparedComparator(
	type: ResolvedType,
	descending: boolean,
	indexes: readonly number[],
	valueOf: (index: number) => string,
): (a: number, b: number) => number {
	let size = 0;
	for (const index of indexes) if (index >= size) size = index + 1;

	/** 0 empty, 1 parsed as the column's type, 2 compared as text. */
	const kind = new Uint8Array(size);
	const parsed = new Float64Array(size);
	const texts: string[] = new Array<string>(size);
	const distinct = new Set<string>();

	for (const index of indexes) {
		const value = valueOf(index);
		if (value.trim() === '') continue;
		const number = type === 'text' ? null : typedValue(type, value);
		if (number === null) {
			kind[index] = 2;
			texts[index] = value;
			distinct.add(value);
		} else {
			kind[index] = 1;
			parsed[index] = number;
		}
	}

	// `compareText` only returns 0 for identical strings, so it is a total order
	// on the distinct values and a rank stands in for it exactly.
	const ordered = [...distinct].sort(compareText);
	const rankOf = new Map<string, number>();
	ordered.forEach((value, rank) => rankOf.set(value, rank));
	const rank = new Int32Array(size);
	for (const index of indexes) {
		if (kind[index] === 2) rank[index] = rankOf.get(texts[index] ?? '') ?? 0;
	}

	const direction = descending ? -1 : 1;
	return (a, b) => {
		const left = kind[a] ?? 0;
		const right = kind[b] ?? 0;
		if (left === 0 || right === 0) {
			if (left === right) return 0;
			return left === 0 ? 1 : -1;
		}
		if (left === 1 && right === 1) return direction * Math.sign((parsed[a] ?? 0) - (parsed[b] ?? 0));
		if (left !== right) return direction * (left === 2 ? 1 : -1);
		return direction * Math.sign((rank[a] ?? 0) - (rank[b] ?? 0));
	};
}

function typedValue(type: ResolvedType, value: string): number | null {
	switch (type) {
		case 'number':
			return parseNumber(value);
		case 'date':
			return parseDate(value);
		case 'boolean': {
			const parsed = parseBoolean(value);
			return parsed === null ? null : Number(parsed);
		}
		case 'text':
			return null;
	}
}

/**
 * Ordering for one column.
 *
 * Empty cells sink to the bottom in **both** directions. An empty cell is a
 * value nobody has filled in, not a value smaller than every other one, and
 * reversing the sort to see the other end of the data should not first show you
 * everything that is missing.
 */
export function comparator(type: ResolvedType, descending: boolean): Comparator {
	const direction = descending ? -1 : 1;

	return (a, b) => {
		const emptyA = a.trim() === '';
		const emptyB = b.trim() === '';
		if (emptyA || emptyB) {
			if (emptyA && emptyB) return 0;
			return emptyA ? 1 : -1;
		}
		return direction * compareValues(a, b, type);
	};
}

function compareValues(a: string, b: string, type: ResolvedType): number {
	switch (type) {
		case 'number': {
			const left = parseNumber(a);
			const right = parseNumber(b);
			if (left === null || right === null) return fallback(a, b, left, right);
			return left - right;
		}
		case 'date': {
			const left = parseDate(a);
			const right = parseDate(b);
			if (left === null || right === null) return fallback(a, b, left, right);
			return left - right;
		}
		case 'boolean': {
			const left = parseBoolean(a);
			const right = parseBoolean(b);
			if (left === null || right === null) return fallback(a, b, left, right);
			return Number(left) - Number(right);
		}
		case 'text':
			return compareText(a, b);
	}
}

/** A value that does not fit the column's type sorts after the ones that do, then by text. */
function fallback(a: string, b: string, left: unknown, right: unknown): number {
	if (left === null && right !== null) return 1;
	if (left !== null && right === null) return -1;
	return compareText(a, b);
}

/**
 * Locale-aware, case-insensitive, and `numeric` so `Note 9` comes before
 * `Note 10` — which is the same fix the type inference makes one level up, for
 * the columns that are only mostly numbers.
 */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * The collator's verdict on its own: two values differing only in case or in an
 * accent are *equal*. That is what a filter's `=` means by equal — `= done`
 * finds `Done` — and it is why the sort does not stop here.
 */
export function compareTextLoosely(a: string, b: string): number {
	return collator.compare(a, b);
}

function compareText(a: string, b: string): number {
	const result = compareTextLoosely(a, b);
	// Ties under `sensitivity: base` are still different strings; order them so
	// the sort is stable across runs rather than left to the engine.
	return result !== 0 ? result : (a < b ? -1 : a > b ? 1 : 0);
}

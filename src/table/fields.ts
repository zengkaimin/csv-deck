/**
 * What a column's own values say about how to edit it, with nothing configured.
 *
 * Every answer here is read off the data that is already in the file, so a
 * checkbox writes the column's own spelling of yes and no, and a list of
 * choices is the values the column already has. Nothing here decides what the
 * file should contain; it only makes it quicker to type what it already does.
 */

import { parseBoolean } from '../csv/types.ts';

/** How a column spells its two states. Null where the column never uses one. */
export interface BooleanWords {
	on: string | null;
	off: string | null;
}

const COUNTERPART: Record<string, string> = { true: 'false', false: 'true', yes: 'no', no: 'yes', y: 'n', n: 'y' };

/**
 * The commonest spelling of each state, exactly as written — `Yes`, `TRUE`, `n`.
 *
 * A column with no "no" in it but empty cells marks "no" by leaving the cell
 * empty, and has no word for it. One with no empty cells either has simply had
 * every box ticked, and its "no" is the partner of its "yes": unticking the
 * last `false` of a column must not make the next untick write an empty cell.
 */
export function booleanWords(values: Iterable<string>): BooleanWords {
	const on = new Map<string, number>();
	const off = new Map<string, number>();
	let blank = false;
	for (const value of values) {
		const word = value.trim();
		if (word === '') {
			blank = true;
			continue;
		}
		const parsed = parseBoolean(word);
		if (parsed === null) continue;
		const counts = parsed ? on : off;
		counts.set(word, (counts.get(word) ?? 0) + 1);
	}
	const yes = commonest(on);
	const no = commonest(off) ?? (blank ? null : partner(yes));
	return { on: yes, off: no };
}

function commonest(counts: Map<string, number>): string | null {
	let best: string | null = null;
	let most = 0;
	for (const [word, count] of counts) {
		if (count > most) {
			best = word;
			most = count;
		}
	}
	return best;
}

/**
 * The value a click on a checkbox writes, or null when the cell is not a
 * yes-or-no at all (an `n/a` in a mostly boolean column stays as it is).
 *
 * Unticking writes the column's own "no" — or empties the cell, when the column
 * has never written one and marks "no" by leaving it blank. Ticking writes its
 * "yes", or the partner of its "no" in the same case, or `true` in a column
 * with nothing in it yet.
 */
export function toggledValue(current: string, words: BooleanWords): string | null {
	const state = current.trim() === '' ? false : parseBoolean(current);
	if (state === null) return null;
	return state ? (words.off ?? '') : (words.on ?? partner(words.off) ?? 'true');
}

/** Whether a cell reads as ticked: empty is unticked, anything else not a boolean is null. */
export function isTicked(value: string): boolean | null {
	return value.trim() === '' ? false : parseBoolean(value);
}

function partner(word: string | null): string | null {
	if (word === null) return null;
	const other = COUNTERPART[word.toLowerCase()];
	if (!other) return null;
	if (word === word.toUpperCase()) return other.toUpperCase();
	if (word[0] === word[0]?.toUpperCase()) return other.charAt(0).toUpperCase() + other.slice(1);
	return other;
}

/** The distinct values of a column, commonest first, then alphabetically. Empty cells are not a choice. */
export function columnOptions(values: Iterable<string>): string[] {
	const counts = new Map<string, number>();
	for (const value of values) {
		if (value.trim() === '') continue;
		counts.set(value, (counts.get(value) ?? 0) + 1);
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([value]) => value);
}

/**
 * The options containing `query`, ignoring case: one that is the query itself
 * first, so typing a value in full never turns into a longer one, then the
 * ones that start with it, then the rest.
 */
export function matchOptions(options: readonly string[], query: string, limit: number): string[] {
	const needle = query.trim().toLowerCase();
	if (needle === '') return options.slice(0, limit);
	const exact: string[] = [];
	const starts: string[] = [];
	const contains: string[] = [];
	for (const option of options) {
		const lower = option.toLowerCase();
		const at = lower.indexOf(needle);
		if (lower.trim() === needle) exact.push(option);
		else if (at === 0) starts.push(option);
		else if (at > 0) contains.push(option);
	}
	return [...exact, ...starts, ...contains].slice(0, limit);
}

const URL = /^https?:\/\/[^\s]+$/i;

/** A cell that is a web address and nothing else. Text that merely mentions one is still text. */
export function isUrl(value: string): boolean {
	return URL.test(value.trim());
}

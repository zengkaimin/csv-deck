import type { FuzzyMatch, TFile } from 'obsidian';

type CsvFile = Pick<TFile, 'name' | 'basename' | 'path'>;

const names = new Intl.Collator(undefined, { numeric: true });

/** Keep namesakes together, with the folder as the tie-breaker. */
export function compareCsvFiles(a: CsvFile, b: CsvFile): number {
	return names.compare(a.basename, b.basename) || names.compare(a.path, b.path);
}

/** Rank before SuggestModal applies its display limit. Keep Obsidian's fuzzy order within each group. */
export function prioritizeCsvNames<T extends CsvFile>(results: FuzzyMatch<T>[], query: string, currentPath?: string): FuzzyMatch<T>[] {
	const term = query.trim();
	if (!term && currentPath) {
		const current = results.find(match => match.item.path === currentPath);
		if (current) return [current, ...results.filter(match => match !== current)];
	}
	if (!term || !results.length || term.includes('/')) return results;
	// Match the original string. Lowercasing characters such as İ changes UTF-16 offsets.
	const literal = new RegExp(term.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), 'iu');

	const exact: FuzzyMatch<T>[] = [];
	const partial: FuzzyMatch<T>[] = [];
	const other: FuzzyMatch<T>[] = [];
	for (const result of results) {
		const { item, match } = result;
		const hit = literal.exec(item.name);
		if (!hit || hit.index >= item.basename.length) {
			other.push(result);
			continue;
		}
		const length = hit[0].length;
		const isExact = hit.index === 0 && (length === item.name.length || length === item.basename.length);
		// A repeated word in the folder can win the native fuzzy match. Highlight the filename instead.
		const start = item.path.length - item.name.length + hit.index;
		const group = isExact ? exact : partial;
		group.push({ item, match: { ...match, matches: [[start, start + length]] } });
	}
	// A search for an open filename should select a namesake in another folder first.
	if (currentPath && exact.length > 1) {
		const current = exact.findIndex(match => match.item.path === currentPath);
		if (current >= 0) exact.push(...exact.splice(current, 1));
	}
	return exact.concat(partial, other);
}

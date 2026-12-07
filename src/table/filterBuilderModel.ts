/**
 * Pure conversion between visual filter builder rows and the plugin's filter
 * expression language (`src/table/filter.ts`).
 *
 * Kept free of Obsidian/DOM imports so every operator round-trips cleanly in
 * Node unit tests.
 */

export type FilterOperator =
	| 'contains'
	| 'not_contains'
	| 'equals'
	| 'not_equals'
	| 'gt'
	| 'gte'
	| 'lt'
	| 'lte'
	| 'is_empty'
	| 'is_not_empty';

export const FILTER_OPERATORS: readonly FilterOperator[] = [
	'contains',
	'not_contains',
	'equals',
	'not_equals',
	'gt',
	'gte',
	'lt',
	'lte',
	'is_empty',
	'is_not_empty',
];

export interface SimpleFilter {
	operator: FilterOperator;
	value: string;
}

export function operatorNeedsValue(op: FilterOperator): boolean {
	return op !== 'is_empty' && op !== 'is_not_empty';
}

/**
 * Turns a visual `(operator, value)` pair into a valid expression for
 * `compileFilter`. Returns an empty string when a value-bearing operator has
 * no value yet, so an unfinished filter row leaves the table unfiltered.
 */
export function composeFilterExpression(operator: FilterOperator, rawValue: string): string {
	if (operator === 'is_empty') return 'is empty';
	if (operator === 'is_not_empty') return 'is not empty';

	const value = rawValue.trim();
	if (value === '') return '';

	switch (operator) {
		case 'contains':
			return value;
		case 'not_contains':
			return `!${quoteIfNeeded(value)}`;
		case 'equals':
			return `= ${quoteIfNeeded(value)}`;
		case 'not_equals':
			return `!= ${quoteIfNeeded(value)}`;
		case 'gt':
			return `> ${quoteIfNeeded(value)}`;
		case 'gte':
			return `>= ${quoteIfNeeded(value)}`;
		case 'lt':
			return `< ${quoteIfNeeded(value)}`;
		case 'lte':
			return `<= ${quoteIfNeeded(value)}`;
	}
}

/**
 * Recognises a single-clause filter expression so the Filter Builder can edit
 * it with structured dropdowns. Complex expressions (`and`, `or`, ranges,
 * regexes) return `null` so the UI preserves them as a raw expression input.
 */
export function parseSimpleFilter(expression: string): SimpleFilter | null {
	const trimmed = expression.trim();
	if (trimmed === '') return { operator: 'contains', value: '' };

	if (/^is\s+empty$/i.test(trimmed)) return { operator: 'is_empty', value: '' };
	if (/^is\s+not\s+empty$/i.test(trimmed)) return { operator: 'is_not_empty', value: '' };

	// Regex or range expressions stay raw.
	if (trimmed.startsWith('/') && trimmed.length > 2 && trimmed.endsWith('/')) return null;

	const opMatch = /^(>=|<=|!=|>|<|=|!)\s*(.+)$/.exec(trimmed);
	if (opMatch) {
		const symbol = opMatch[1];
		const rest = opMatch[2]?.trim() ?? '';
		if (hasUnquotedConnective(rest)) return null;
		const value = unquote(rest);
		switch (symbol) {
			case '>=':
				return { operator: 'gte', value };
			case '<=':
				return { operator: 'lte', value };
			case '!=':
				return { operator: 'not_equals', value };
			case '>':
				return { operator: 'gt', value };
			case '<':
				return { operator: 'lt', value };
			case '=':
				return { operator: 'equals', value };
			case '!':
				return { operator: 'not_contains', value };
			default:
				return null;
		}
	}

	// Range expressions (`10..20`, `..80`, `80..`) stay raw.
	if (trimmed.includes('..')) return null;

	return { operator: 'contains', value: trimmed };
}

function quoteIfNeeded(value: string): string {
	if (/[\s,"']|\b(and|or)\b/i.test(value)) {
		return `"${value.replaceAll('"', '\\"')}"`;
	}
	return value;
}

function unquote(value: string): string {
	if (
		value.length >= 2 &&
		((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
	) {
		return value.slice(1, -1).replaceAll('\\"', '"');
	}
	return value;
}

function hasUnquotedConnective(rest: string): boolean {
	if (
		rest.length >= 2 &&
		((rest.startsWith('"') && rest.endsWith('"') && !rest.slice(1, -1).includes('"')) ||
			(rest.startsWith("'") && rest.endsWith("'") && !rest.slice(1, -1).includes("'")))
	) {
		return false;
	}
	return /,|\s+(?:and|or)\s+/i.test(rest);
}

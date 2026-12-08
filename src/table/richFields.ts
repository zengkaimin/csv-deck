import { parseNumber } from '../csv/types.ts';
import type { CellTest } from './filter.ts';
import { compileFilter } from './filter.ts';
import type { FilterOperator } from './filterBuilderModel.ts';
import { FILTER_OPERATORS, composeFilterExpression } from './filterBuilderModel.ts';
import { PILL_TONES, pillTone } from './viewHelpers.ts';
import type { Column, TableModel } from './viewModel.ts';

/**
 * Pure models for Multi-Dimensional Table enhancements on top of untouched CSV:
 * - Rich field formats (multi-select tags, 1–5 star rating, progress bar, currency, percent)
 * - Fixed option colour overrides
 * - Conditional formatting rules (cell or full-row highlight)
 */

export const FIELD_FORMAT_KINDS = ['multiSelect', 'rating', 'progress', 'currency', 'percent'] as const;
export type FieldFormatKind = (typeof FIELD_FORMAT_KINDS)[number];

export interface FieldFormat {
	kind: FieldFormatKind;
	/** Currency symbol for `currency` format (e.g. "$", "¥", "€"). Defaults to "$". */
	symbol?: string;
}

export type RuleScope = 'cell' | 'row';

export interface ConditionalRule {
	id: string;
	columnKey: string;
	operator: FilterOperator;
	value: string;
	/** Semantic colour tone index 0..7. */
	tone: number;
	scope: RuleScope;
}

export interface CompiledRule {
	rule: ConditionalRule;
	column: Column;
	test: CellTest;
}

export function isFieldFormatKind(value: unknown): value is FieldFormatKind {
	return typeof value === 'string' && (FIELD_FORMAT_KINDS as readonly string[]).includes(value);
}

export function isFilterOperator(value: unknown): value is FilterOperator {
	return typeof value === 'string' && (FILTER_OPERATORS as readonly string[]).includes(value);
}

// ---------------------------------------------------------------- multi-select

/** Splits a cell like "SEO, 工具; 高潜" into unique trimmed tags. */
export function parseMultiSelect(raw: string): string[] {
	if (!raw.trim()) return [];
	const parts = raw.split(/[;,，；]/);
	const seen = new Set<string>();
	const out: string[] = [];
	for (const part of parts) {
		const trimmed = part.trim();
		if (!trimmed) continue;
		const key = trimmed.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		out.push(trimmed);
	}
	return out;
}

export function formatMultiSelect(items: readonly string[]): string {
	return items.map((item) => item.trim()).filter(Boolean).join(', ');
}

export function toggleMultiSelectValue(current: string, option: string): string {
	const trimmed = option.trim();
	if (!trimmed) return current;
	const items = parseMultiSelect(current);
	const target = trimmed.toLowerCase();
	const exists = items.some((item) => item.toLowerCase() === target);
	const next = exists ? items.filter((item) => item.toLowerCase() !== target) : [...items, trimmed];
	return formatMultiSelect(next);
}

/** Collects distinct tags across all cells in a multi-select column, commonest first. */
export function multiSelectOptions(values: readonly string[], limit = 60): string[] {
	const counts = new Map<string, { label: string; count: number }>();
	for (const cell of values) {
		for (const tag of parseMultiSelect(cell)) {
			const key = tag.toLowerCase();
			const existing = counts.get(key);
			if (existing) existing.count++;
			else counts.set(key, { label: tag, count: 1 });
		}
	}
	return [...counts.values()]
		.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
		.slice(0, limit)
		.map((entry) => entry.label);
}

// --------------------------------------------------------------------- rating

/** Parses a 0..5 star rating from numeric text or star glyphs ("★★★★"). */
export function parseRating(raw: string): number {
	const trimmed = raw.trim();
	if (!trimmed) return 0;
	const stars = (trimmed.match(/★/g) ?? []).length;
	if (stars > 0) return Math.min(5, stars);
	const num = parseNumber(trimmed);
	if (num === null) return 0;
	return Math.max(0, Math.min(5, Math.round(num)));
}

// ------------------------------------------------------------------- progress

/**
 * Parses a percentage 0..100 from `75`, `75%`, or fractional `0.75` (when 0 < n <= 1
 * and there is a decimal point, e.g. `0.42` → `42`). Returns null for non-numeric text.
 */
export function parseProgress(raw: string): number | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	if (trimmed.endsWith('%')) {
		const num = parseNumber(trimmed.slice(0, -1).trim());
		return num === null ? null : Math.max(0, Math.min(100, Math.round(num)));
	}
	const num = parseNumber(trimmed);
	if (num === null) return null;
	if (num > 0 && num <= 1 && trimmed.includes('.')) {
		return Math.max(0, Math.min(100, Math.round(num * 100)));
	}
	return Math.max(0, Math.min(100, Math.round(num)));
}

// ---------------------------------------------------------- currency & percent

export function formatCurrencyValue(raw: string, symbol = '$'): string | null {
	const num = parseNumber(raw.trim());
	if (num === null) return null;
	const sign = num < 0 ? '-' : '';
	const abs = Math.abs(num);
	const formatted = Number.isInteger(abs)
		? abs.toLocaleString()
		: abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	return `${sign}${symbol}${formatted}`;
}

export function formatPercentValue(raw: string): string | null {
	const trimmed = raw.trim();
	if (!trimmed) return null;
	if (trimmed.endsWith('%')) {
		const num = parseNumber(trimmed.slice(0, -1).trim());
		return num === null ? null : `${roundCompact(num)}%`;
	}
	const num = parseNumber(trimmed);
	if (num === null) return null;
	if (num > 0 && num < 1 && trimmed.includes('.')) {
		return `${roundCompact(num * 100)}%`;
	}
	return `${roundCompact(num)}%`;
}

function roundCompact(n: number): string {
	return String(Math.round(n * 100) / 100);
}

// ------------------------------------------------------------- option colours

/** Returns the pinned tone (0..7) for a column option, or deterministic `pillTone`. */
export function resolveOptionTone(value: string, columnColors?: Readonly<Record<string, number>>): number {
	const key = value.trim().toLowerCase();
	if (columnColors && key in columnColors) {
		const pinned = columnColors[key];
		if (typeof pinned === 'number' && Number.isInteger(pinned) && pinned >= 0 && pinned < PILL_TONES) {
			return pinned;
		}
	}
	return pillTone(value);
}

// ------------------------------------------------------- conditional rules

export function compileConditionalRules(
	rules: readonly ConditionalRule[],
	columns: readonly Column[],
): CompiledRule[] {
	const byKey = new Map(columns.map((column) => [column.key, column]));
	const compiled: CompiledRule[] = [];
	for (const rule of rules) {
		const column = byKey.get(rule.columnKey);
		if (!column) continue;
		const expr = composeFilterExpression(rule.operator, rule.value);
		if (!expr) continue;
		const parsed = compileFilter(expr);
		if (!parsed.test || parsed.problem) continue;
		compiled.push({ rule, column, test: parsed.test });
	}
	return compiled;
}

/** First matching row-scoped conditional rule tone (0..7) for `rowIndex`, or null. */
export function matchRowRuleTone(
	compiled: readonly CompiledRule[],
	rowIndex: number,
	model: TableModel,
): number | null {
	for (const entry of compiled) {
		if (entry.rule.scope !== 'row') continue;
		const text = model.values.text(rowIndex, entry.column);
		if (entry.test(text)) return entry.rule.tone;
	}
	return null;
}

/** First matching cell-scoped conditional rule tone (0..7) for a cell, or null. */
export function matchCellRuleTone(
	compiled: readonly CompiledRule[],
	columnKey: string,
	text: string,
): number | null {
	for (const entry of compiled) {
		if (entry.rule.scope !== 'cell' || entry.rule.columnKey !== columnKey) continue;
		if (entry.test(text)) return entry.rule.tone;
	}
	return null;
}

import type { ResolvedType } from '../csv/types.ts';
import { parseBoolean, parseNumber } from '../csv/types.ts';
import type { FieldFormat } from './richFields.ts';
import { parseMultiSelect } from './richFields.ts';
import type { TableModel } from './viewModel.ts';
import { CELL_ERROR } from './viewModel.ts';
import { columnLabel } from '../i18n.ts';

/**
 * Pure Markdown + YAML Frontmatter generator for converting a single CSV row
 * into a native Obsidian note with Properties.
 */

export interface RowNoteOptions {
	fieldFormats?: Readonly<Record<string, FieldFormat>>;
	sourceCsvPath?: string;
	customTitle?: string;
}

export interface GeneratedRowNote {
	suggestedTitle: string;
	content: string;
}

const ILLEGAL_FILE_CHARS = /[\\/:*?"<>|#^[\]]+/g;

/** Produces a safe cross-platform Obsidian filename (without `.md`). */
export function sanitizeFileName(raw: string, fallback: string): string {
	const firstLine = raw.split(/\r?\n/)[0] ?? '';
	const clean = firstLine
		.replace(ILLEGAL_FILE_CHARS, ' ')
		.replace(/\s+/g, ' ')
		.replace(/^\.+|\.+$/g, '')
		.trim()
		.slice(0, 90)
		.trim();
	return clean || fallback;
}

/** Turns a CSV column header into a valid YAML property key. */
export function sanitizeYamlKey(name: string, index: number, used: Set<string>): string {
	let base = name
		.trim()
		.replace(/[\r\n:]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (!base) base = `column_${index + 1}`;
	// Quote YAML key if it contains special YAML syntax characters
	let candidate = base;
	let suffix = 2;
	while (used.has(candidate.toLowerCase())) {
		candidate = `${base}_${suffix++}`;
	}
	used.add(candidate.toLowerCase());
	return /[^\w\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af-]/.test(candidate)
		? `"${candidate.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
		: candidate;
}

/** Formats a single CSV cell value as valid YAML for Obsidian Properties. */
export function formatYamlValue(value: string, type: ResolvedType, isMultiSelect = false): string {
	const trimmed = value.trim();
	if (isMultiSelect) {
		const tags = parseMultiSelect(trimmed);
		if (tags.length === 0) return '[]';
		return `\n${tags.map((tag) => `  - ${quoteYamlString(tag)}`).join('\n')}`;
	}
	if (type === 'boolean') {
		const b = parseBoolean(trimmed);
		if (b !== null) return b ? 'true' : 'false';
	}
	if (type === 'number') {
		const n = parseNumber(trimmed);
		if (n !== null && !trimmed.startsWith('0') && /^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
			return String(n);
		}
	}
	if (type === 'date' && /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(trimmed)) {
		return trimmed.replace(' ', 'T');
	}
	return quoteYamlString(trimmed);
}

function quoteYamlString(raw: string): string {
	const singleLine = raw.replace(/\r?\n/g, ' ').trim();
	return `"${singleLine.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Builds a clean Obsidian Markdown note (YAML frontmatter + heading + long-text body) from a row. */
export function buildNoteFromRow(
	model: TableModel,
	rowIndex: number,
	options: RowNoteOptions = {},
): GeneratedRowNote {
	const firstCol = model.columns[0];
	const rawFirst = firstCol ? model.values.text(rowIndex, firstCol).trim() : '';
	const suggestedTitle = sanitizeFileName(
		options.customTitle ?? rawFirst,
		`Row ${rowIndex}`,
	);

	const yamlLines: string[] = ['---'];
	const usedKeys = new Set<string>();
	const longSections: { heading: string; body: string }[] = [];

	if (options.sourceCsvPath) {
		const base = options.sourceCsvPath.replace(/^.*\//, '');
		usedKeys.add('source');
		yamlLines.push(`source: ${quoteYamlString(`[[${base}]]`)}`);
	}

	for (const column of model.columns) {
		const raw = model.values.text(rowIndex, column);
		if (column.computed && raw === CELL_ERROR) continue;
		const trimmed = raw.trim();
		if (!trimmed) continue;

		const key = sanitizeYamlKey(column.name, column.index, usedKeys);
		const isMulti = options.fieldFormats?.[column.key]?.kind === 'multiSelect';
		const formatted = formatYamlValue(trimmed, column.type, isMulti);
		const propLine = formatted.startsWith('\n') ? `${key}:${formatted}` : `${key}: ${formatted}`;
		if (trimmed.includes('\n') || trimmed.length > 180) {
			longSections.push({
				heading: columnLabel(column),
				body: trimmed,
			});
			if (trimmed.length <= 240 && !trimmed.includes('\n')) {
				yamlLines.push(propLine);
			}
		} else {
			yamlLines.push(propLine);
		}
	}

	yamlLines.push('---');

	const bodyParts: string[] = [yamlLines.join('\n'), '', `# ${suggestedTitle}`];
	for (const section of longSections) {
		bodyParts.push('', `## ${section.heading}`, '', section.body);
	}
	bodyParts.push('');

	return {
		suggestedTitle,
		content: bodyParts.join('\n'),
	};
}

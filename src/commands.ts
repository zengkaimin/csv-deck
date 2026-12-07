import type { App, Editor, MarkdownFileInfo, MarkdownView, TFile } from 'obsidian';
import { Notice } from 'obsidian';

import type { CsvDocument } from './csv/document.ts';
import { fromMatrix, toMatrix } from './csv/model.ts';
import { parseCsv } from './csv/parse.ts';
import { serializeCsv } from './csv/serialize.ts';
import { formatExportedCsvNotice, formatTableToCsvNotice, t } from './i18n.ts';
import { findTableAt, toMarkdownTable } from './markdownTable.ts';
import { prompt } from './modals.ts';

/**
 * Turning the pipe table under the cursor into a real CSV file.
 *
 * The note is left alone. Extracting data out of a note and deleting it from
 * the note are two decisions, and a command that makes both on your behalf is
 * one you have to check afterwards. What comes back is a Notice with the path,
 * and the new file open in a tab.
 */

export async function tableToCsvFile(
	app: App,
	editor: Editor,
	context: MarkdownView | MarkdownFileInfo,
): Promise<void> {
	const lines = editor.getValue().split('\n');
	const table = findTableAt(lines, editor.getCursor().line);
	if (!table) {
		new Notice(t('noMarkdownTableHere'));
		return;
	}

	const note = context.file;
	const folder = note?.parent?.path ?? '';
	const base = note ? note.basename : 'table';
	const path = await availablePath(app, folder, base);

	const doc = fromMatrix(table.rows);
	const file = await app.vault.create(path, serializeCsv(doc));
	await app.workspace.getLeaf(true).openFile(file);
	new Notice(formatTableToCsvNotice(table.rows.length - 1, file.path));
}

/** True when there is a table to convert — used for the command's `checkCallback`. */
export function hasTableAtCursor(editor: Editor): boolean {
	return findTableAt(editor.getValue().split('\n'), editor.getCursor().line) !== null;
}

/** Creates a new starter CSV file in the given folder (or vault root) and opens it. */
export async function createNewCsvFile(app: App, folderPath = ''): Promise<void> {
	const rawName = await prompt(app, {
		title: t('newCsvFile'),
		label: t('newCsvNameLabel'),
		value: t('newCsvDefaultName'),
		cta: t('create'),
	});
	if (rawName === null) return;

	const cleaned = rawName.trim().replace(/\.csv$/i, '').replace(/[\\/:*?"<>|]/g, '-');
	const base = cleaned || t('newCsvDefaultName');
	const normalizedFolder = folderPath === '/' ? '' : folderPath;
	const path = await availablePath(app, normalizedFolder, base);

	const doc = fromMatrix([
		['Name', 'Status', 'Notes'],
		['', '', ''],
	]);
	const file = await app.vault.create(path, serializeCsv(doc));
	await app.workspace.getLeaf(false).openFile(file);
}

/** Exports a matrix (header + filtered rows) into a new CSV file borrowing the source dialect. */
export async function exportMatrixToCsvFile(
	app: App,
	rows: readonly (readonly string[])[],
	options: { folderPath: string; defaultBaseName: string; dialect?: CsvDocument },
): Promise<void> {
	const rawName = await prompt(app, {
		title: t('exportFilteredTitle'),
		label: t('newCsvNameLabel'),
		value: options.defaultBaseName,
		cta: t('exportFilteredCta'),
	});
	if (rawName === null) return;

	const cleaned = rawName.trim().replace(/\.csv$/i, '').replace(/[\\/:*?"<>|]/g, '-');
	const base = cleaned || options.defaultBaseName;
	const normalizedFolder = options.folderPath === '/' ? '' : options.folderPath;
	const path = await availablePath(app, normalizedFolder, base);

	const exported = fromMatrix(rows, options.dialect);
	const file = await app.vault.create(path, serializeCsv(exported));
	await app.workspace.getLeaf(true).openFile(file);
	new Notice(formatExportedCsvNotice(Math.max(0, rows.length - 1), file.path));
}

/** Reads a `.csv` file from the vault and copies it as a Markdown pipe table. */
export async function copyCsvFileAsMarkdown(app: App, file: TFile): Promise<void> {
	const text = await app.vault.cachedRead(file);
	const doc = parseCsv(text);
	if (doc.rows.length === 0) {
		new Notice(t('fileEmpty'));
		return;
	}
	await navigator.clipboard.writeText(toMarkdownTable(toMatrix(doc)));
	new Notice(t('copiedMarkdownNotice'));
}

/**
 * `Note.csv`, or `Note 2.csv`, and so on. Obsidian has an internal helper for
 * this; it is not in the public API, and quietly overwriting somebody's file is
 * not an acceptable substitute.
 */
async function availablePath(app: App, folder: string, base: string): Promise<string> {
	const prefix = folder ? `${folder}/` : '';
	for (let suffix = 1; suffix < 1000; suffix++) {
		const name = suffix === 1 ? base : `${base} ${suffix}`;
		const path = `${prefix}${name}.csv`;
		if (!app.vault.getAbstractFileByPath(path)) return path;
	}
	throw new Error('Could not find an unused file name.');
}

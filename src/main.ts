import { Plugin, TFile, debounce } from 'obsidian';

import { hasTableAtCursor, tableToCsvFile } from './commands.ts';
import { CsvDeckSettingTab } from './settings.ts';
import type { CsvDeckSettings, StoredViewState } from './state.ts';
import {
	DEFAULT_SETTINGS,
	fromStored,
	isDefaultState,
	nonLayoutStored,
	parseData,
	pruneFiles,
	pruneMissingPaths,
	renamePath,
	toStored,
} from './state.ts';
import type { ViewState } from './table/viewModel.ts';
import { CSV_DECK_VIEW, CsvDeckView } from './view.ts';
import type { ViewHost } from './view.ts';

/** Debounce for `data.json`, which every sort, resize and formula edit asks to save. */
const DATA_SAVE_DELAY = 500;

export default class CsvDeckPlugin extends Plugin implements ViewHost {
	override settings: CsvDeckSettings = { ...DEFAULT_SETTINGS };
	/** Per-CSV layout and derived formulas, keyed by vault path inside `data.json`. */
	private files: Record<string, StoredViewState> = {};
	/** View state changed since `data.json` was last written. */
	private dataDirty = false;
	private readonly persistSoon = debounce(
		() => {
			this.dataDirty = false;
			void this.persist();
		},
		DATA_SAVE_DELAY,
		true,
	);

	override async onload(): Promise<void> {
		const data = parseData(await this.loadData());
		this.settings = data.settings;
		this.files = data.files;

		this.registerView(CSV_DECK_VIEW, (leaf) => new CsvDeckView(leaf, this));
		// One plugin per extension: whichever registers `csv` wins, and CSV Lite,
		// CSV Editor and csvzall all want the same one.
		this.registerExtensions(['csv'], CSV_DECK_VIEW);

		this.addSettingTab(new CsvDeckSettingTab(this.app, this));
		this.addCommands();
		this.followFiles();

		// Garbage-collect entries for CSV files deleted or renamed outside Obsidian.
		this.app.workspace.onLayoutReady(() => {
			if (pruneMissingPaths(this.files, (path) => this.app.vault.getFileByPath(path) !== null)) {
				void this.persist();
			}
		});
	}

	override onunload(): void {
		this.persistSoon.cancel();
		if (this.dataDirty) void this.persist();
	}

	private addCommands(): void {
		this.addCommand({
			id: 'table-to-csv-file',
			name: 'Convert Markdown table to a CSV file',
			editorCheckCallback: (checking, editor, context) => {
				if (checking) return hasTableAtCursor(editor);
				void tableToCsvFile(this.app, editor, context);
				return true;
			},
		});

		this.addCommand({
			id: 'toggle-source',
			name: 'Toggle between the table and the plain text',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.toggleSource();
				return true;
			},
		});

		this.addCommand({
			id: 'toggle-row-inspector',
			name: 'Toggle row details panel',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.toggleInspector();
				return true;
			},
		});

		this.addCommand({
			id: 'toggle-gallery-view',
			name: 'Toggle between table and gallery view',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.toggleViewMode();
				return true;
			},
		});
	}

	/**
	 * View state and derived formulas live under the CSV's vault path in
	 * `data.json`, so renaming or moving a CSV migrates its entry and deleting a
	 * CSV removes its entry immediately.
	 */
	private followFiles(): void {
		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				if (!(file instanceof TFile) || file.extension !== 'csv') return;
				if (renamePath(this.files, oldPath, file.path)) void this.persist();
			}),
		);
		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				if (!(file instanceof TFile) || file.extension !== 'csv') return;
				if (file.path in this.files) {
					delete this.files[file.path];
					void this.persist();
				}
			}),
		);
	}

	private persist(): Promise<void> {
		return this.saveData({ settings: this.settings, files: this.files });
	}

	// -------------------------------------------------------------- ViewHost

	viewStateFor(path: string): ViewState {
		const entry = this.files[path];
		if (!this.settings.rememberViewState) {
			return entry ? fromStored(nonLayoutStored(entry)) : fromStored(undefined);
		}
		return fromStored(entry);
	}

	saveViewState(path: string, state: ViewState): void {
		if (!path) return;
		const stored = this.settings.rememberViewState ? toStored(state) : nonLayoutStored(state);
		// Re-inserted rather than updated in place, so insertion order is recency
		// order and `pruneFiles` can evict what has not been looked at in longest.
		delete this.files[path];
		if (!isDefaultState(stored)) this.files[path] = stored;
		pruneFiles(this.files);

		this.dataDirty = true;
		this.persistSoon();
	}

	async saveSettings(): Promise<void> {
		await this.persist();
		// Row numbers, widths and quoting style change what every open table does.
		for (const leaf of this.app.workspace.getLeavesOfType(CSV_DECK_VIEW)) {
			if (leaf.view instanceof CsvDeckView) leaf.view.refresh();
		}
	}

	async forgetAllViewState(): Promise<void> {
		const kept: Record<string, StoredViewState> = {};
		for (const [path, entry] of Object.entries(this.files)) {
			const preserved = nonLayoutStored(entry);
			if (!isDefaultState(preserved)) kept[path] = preserved;
		}
		this.files = kept;
		await this.saveSettings();
	}
}

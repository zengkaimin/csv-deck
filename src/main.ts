import { Platform, Plugin, TFile, TFolder, debounce, getLanguage } from 'obsidian';

import { copyCsvFileAsMarkdown, createNewCsvFile, hasTableAtCursor, tableToCsvFile } from './commands.ts';
import { registerCsvEmbedPostProcessor } from './embed.ts';
import { setAppLanguage, t } from './i18n.ts';
import { ICONS, registerIcons } from './icons.ts';
import { CsvDeckSettingTab } from './settings.ts';
import type { CsvDeckSettings, StoredViewState } from './state.ts';
import {
	DEFAULT_SETTINGS,
	fromStored,
	isDefaultState,
	mergeExternalData,
	nonLayoutStored,
	parseData,
	pruneFiles,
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
	/** Desktop native status bar mirror for the active CSV Deck view. */
	private statusBarEl: HTMLElement | null = null;
	/** View state changed since `data.json` was last written. */
	private dataDirty = false;
	/** Settings or specific CSV paths modified locally and not yet flushed to `data.json`. */
	private dirtySettings = false;
	private readonly dirtyPaths = new Set<string>();
	private readonly stateListeners = new Set<(changedPaths: ReadonlySet<string> | null) => void>();
	private readonly persistSoon = debounce(
		() => {
			this.dataDirty = false;
			void this.persist();
		},
		DATA_SAVE_DELAY,
		true,
	);

	override async onload(): Promise<void> {
		setAppLanguage(getLanguage());
		registerIcons();
		const data = parseData(await this.loadData());
		this.settings = data.settings;
		this.files = data.files;

		this.registerView(CSV_DECK_VIEW, (leaf) => new CsvDeckView(leaf, this));
		// One plugin per extension: whichever registers `csv` wins, and CSV Lite,
		// CSV Editor and csvzall all want the same one.
		this.registerExtensions(['csv'], CSV_DECK_VIEW);
		this.registerHoverLinkSource(CSV_DECK_VIEW, { display: 'CSV Deck', defaultMod: true });
		registerCsvEmbedPostProcessor(
			this.app,
			(processor) => this.registerMarkdownPostProcessor(processor),
			(path) => this.viewStateFor(path),
			(listener) => this.subscribeStateChanges(listener),
		);

		if (!Platform.isMobile) {
			this.statusBarEl = this.addStatusBarItem();
			this.statusBarEl.addClass('csv-deck-statusbar-item', 'is-hidden');
			this.registerEvent(
				this.app.workspace.on('active-leaf-change', () => {
					this.syncActiveStatusBar();
				}),
			);
		}

		this.addSettingTab(new CsvDeckSettingTab(this.app, this));
		this.addCommands();
		this.registerFileMenu();
		this.followFiles();
	}

	/**
	 * Reloads `data.json` when another device updates it via Obsidian Sync,
	 * iCloud, Syncthing, etc., so conditional rules, formulas, and rich field
	 * formats apply immediately without restarting Obsidian or being overwritten
	 * by stale in-memory state.
	 */
	override async onExternalSettingsChange(): Promise<void> {
		const incoming = parseData(await this.loadData());
		const merged = mergeExternalData(
			{ settings: this.settings, files: this.files },
			incoming,
			this.dirtySettings,
			this.dirtyPaths,
		);
		this.settings = merged.data.settings;
		this.files = merged.data.files;

		if (!merged.settingsChanged && merged.changedPaths.size === 0) return;

		for (const leaf of this.app.workspace.getLeavesOfType(CSV_DECK_VIEW)) {
			if (!(leaf.view instanceof CsvDeckView)) continue;
			const path = leaf.view.file?.path ?? '';
			if (merged.settingsChanged || (path && merged.changedPaths.has(path))) {
				leaf.view.reloadViewState();
			}
		}

		this.notifyStateListeners(merged.settingsChanged ? null : merged.changedPaths);
	}

	override onunload(): void {
		this.persistSoon.cancel();
		if (this.dataDirty) void this.persist();
		this.stateListeners.clear();
	}

	private addCommands(): void {
		this.addCommand({
			id: 'new-csv-file',
			name: 'Create new CSV file',
			callback: () => {
				const activeFolder = this.app.workspace.getActiveFile()?.parent?.path ?? '';
				void createNewCsvFile(this.app, activeFolder);
			},
		});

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
			id: 'add-row',
			name: 'Add a new row',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view || view.readOnly) return false;
				if (!checking) view.openAddRow();
				return true;
			},
		});

		this.addCommand({
			id: 'focus-search',
			name: 'Search in current CSV',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.focusSearch();
				return true;
			},
		});

		this.addCommand({
			id: 'find-and-replace',
			name: 'Find and replace',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view || view.readOnly) return false;
				if (!checking) void view.openFindReplace();
				return true;
			},
		});

		this.addCommand({
			id: 'remove-duplicates',
			name: 'Remove duplicate rows',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view || view.readOnly) return false;
				if (!checking) void view.openDedupe();
				return true;
			},
		});

		this.addCommand({
			id: 'keyboard-shortcuts',
			name: 'Show keyboard shortcuts',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.openShortcuts();
				return true;
			},
		});

		this.addCommand({
			id: 'fill-down',
			name: 'Fill down',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view || view.readOnly) return false;
				if (!checking) view.fillDown();
				return true;
			},
		});

		this.addCommand({
			id: 'jump-to-row',
			name: 'Jump to row',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.openJumpToRow();
				return true;
			},
		});

		this.addCommand({
			id: 'jump-to-column',
			name: 'Jump to column',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.openJumpToColumn();
				return true;
			},
		});

		this.addCommand({
			id: 'export-filtered-csv',
			name: 'Export filtered rows to new CSV',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) void view.exportFilteredToCsv();
				return true;
			},
		});

		this.addCommand({
			id: 'copy-filtered-markdown',
			name: 'Copy filtered rows as Markdown',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) void view.copyFilteredAsMarkdown();
				return true;
			},
		});

		this.addCommand({
			id: 'switch-table-view',
			name: 'Switch to table view',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.setMode('grid');
				return true;
			},
		});

		this.addCommand({
			id: 'switch-gallery-view',
			name: 'Switch to gallery view',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.setMode('gallery');
				return true;
			},
		});

		this.addCommand({
			id: 'switch-board-view',
			name: 'Switch to board view',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.setMode('board');
				return true;
			},
		});

		this.addCommand({
			id: 'switch-chart-view',
			name: 'Switch to chart view',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.setMode('chart');
				return true;
			},
		});

		this.addCommand({
			id: 'conditional-rules',
			name: 'Conditional highlighting',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.openConditionalRules();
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
			id: 'clear-filters',
			name: 'Clear all filters',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.clearFilters();
				return true;
			},
		});

		this.addCommand({
			id: 'copy-as-markdown',
			name: 'Copy as Markdown table',
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) void view.copyAsMarkdown();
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
	}

	/** Adds CSV Deck actions directly to Obsidian's native File Explorer context menus. */
	private registerFileMenu(): void {
		this.registerEvent(
			this.app.workspace.on('file-menu', (menu, file) => {
				if (file instanceof TFolder) {
					menu.addItem((item) =>
						item
							.setTitle(t('newCsvFile'))
							.setIcon(ICONS.table)
							.onClick(() => void createNewCsvFile(this.app, file.path)),
					);
				} else if (file instanceof TFile && file.extension === 'csv') {
					menu.addItem((item) =>
						item
							.setTitle(t('copyAsMarkdown'))
							.setIcon(ICONS.markdown)
							.onClick(() => void copyCsvFileAsMarkdown(this.app, file)),
					);
				}
			}),
		);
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
		this.dirtySettings = false;
		this.dirtyPaths.clear();
		return this.saveData({ settings: this.settings, files: this.files });
	}

	private subscribeStateChanges(listener: (changedPaths: ReadonlySet<string> | null) => void): () => void {
		this.stateListeners.add(listener);
		return () => {
			this.stateListeners.delete(listener);
		};
	}

	private notifyStateListeners(changedPaths: ReadonlySet<string> | null): void {
		for (const listener of this.stateListeners) {
			listener(changedPaths);
		}
	}

	// -------------------------------------------------------------- ViewHost

	updateStatusBar(view: CsvDeckView, status: { text: string; selection: string | null }): void {
		if (!this.statusBarEl) return;
		if (this.app.workspace.getActiveViewOfType(CsvDeckView) !== view) return;
		this.renderStatusBar(status);
	}

	private syncActiveStatusBar(): void {
		if (!this.statusBarEl) return;
		const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
		if (!view) {
			this.statusBarEl.empty();
			this.statusBarEl.addClass('is-hidden');
			return;
		}
		this.renderStatusBar(view.getStatusSummary());
	}

	private renderStatusBar(status: { text: string; selection: string | null }): void {
		const el = this.statusBarEl;
		if (!el) return;
		el.empty();
		if (!status.text && !status.selection) {
			el.addClass('is-hidden');
			return;
		}
		el.removeClass('is-hidden');
		if (status.selection) {
			el.createSpan({ cls: 'csv-deck-status-selection', text: status.selection });
			if (status.text) el.createSpan({ cls: 'csv-deck-status-sep', text: ' · ' });
		}
		if (status.text) {
			el.createSpan({ text: status.text });
		}
	}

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

		this.dirtyPaths.add(path);
		this.dataDirty = true;
		this.persistSoon();
		this.notifyStateListeners(new Set([path]));
	}

	async saveSettings(): Promise<void> {
		this.dirtySettings = true;
		this.persistSoon.cancel();
		this.dataDirty = false;
		await this.persist();
		// Row numbers, widths and quoting style change what every open table does.
		for (const leaf of this.app.workspace.getLeavesOfType(CSV_DECK_VIEW)) {
			if (leaf.view instanceof CsvDeckView) leaf.view.refresh();
		}
		this.notifyStateListeners(null);
	}

	async forgetAllViewState(): Promise<void> {
		const kept: Record<string, StoredViewState> = {};
		for (const [path, entry] of Object.entries(this.files)) {
			const preserved = nonLayoutStored(entry);
			if (!isDefaultState(preserved)) kept[path] = preserved;
		}
		this.files = kept;
		this.persistSoon.cancel();
		this.dataDirty = false;
		await this.persist();
		for (const leaf of this.app.workspace.getLeavesOfType(CSV_DECK_VIEW)) {
			if (leaf.view instanceof CsvDeckView) leaf.view.reloadViewState();
		}
		this.notifyStateListeners(null);
	}
}

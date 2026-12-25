import { Notice, Platform, Plugin, TFile, TFolder, debounce, getLanguage } from 'obsidian';

import { copyCsvFileAsMarkdown, createNewCsvFile, hasTableAtCursor, tableToCsvFile } from './commands.ts';
import { compareCsvFiles } from './csvFileSearch.ts';
import { csvEmbedEditorExtension, registerCsvEmbedPostProcessor } from './embed.ts';
import { setAppLanguage, t } from './i18n.ts';
import { ICONS, registerIcons } from './icons.ts';
import { CsvFileSuggestModal } from './modals.ts';
import { CsvDeckSettingTab } from './settings.ts';
import type { CsvDeckSettings, StoredViewState } from './state.ts';
import {
	DEFAULT_SETTINGS,
	changedSettings,
	fromStored,
	isDefaultState,
	mergeExternalData,
	nonLayoutStored,
	parseData,
	pruneFiles,
	renamePath,
	toStored,
} from './state.ts';
import { emptyViewState, type ViewState } from './table/viewModel.ts';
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
	/** Writes of `data.json` that have started and not finished, and what each carries. */
	private readonly flushing = new Set<{ settings: boolean; paths: Set<string> }>();
	/** The last write of `data.json` failed, and the user has been told. */
	private saveFailed = false;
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
		this.addRibbonIcon(ICONS.brand, t('browseCsvData'), () => this.openCsvBrowser());
		this.registerHoverLinkSource(CSV_DECK_VIEW, { display: 'CSV Deck', defaultMod: true });
		registerCsvEmbedPostProcessor(
			this.app,
			(processor) => this.registerMarkdownPostProcessor(processor),
			(path) => this.viewStateFor(path),
			(listener) => this.subscribeStateChanges(listener),
		);
		this.registerEditorExtension(
			csvEmbedEditorExtension(
				this.app,
				(path) => this.viewStateFor(path),
				(listener) => this.subscribeStateChanges(listener),
			),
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

	/** Once in CSV Deck, the ribbon is a file switcher. Other CSV views still open directly. */
	private openCsvBrowser(): void {
		const active = this.app.workspace.getActiveFile();
		const current = this.app.workspace.getActiveViewOfType(CsvDeckView)?.file;
		if (!current && active instanceof TFile && active.extension.toLowerCase() === 'csv') {
			void this.app.workspace.getLeaf(false).openFile(active);
			return;
		}

		const files = this.app.vault
			.getFiles()
			.filter((file) => file.extension.toLowerCase() === 'csv')
			.sort(compareCsvFiles);
		if (files.length === 0) {
			new Notice(t('noCsvFiles'));
			return;
		}

		const modal = new CsvFileSuggestModal(this.app, files, (file) => {
			if (file.path !== current?.path) void this.app.workspace.getLeaf(false).openFile(file);
		}, current?.path);
		modal.open();
	}

	/**
	 * Reloads `data.json` when another device updates it via Obsidian Sync,
	 * iCloud, Syncthing, etc., so conditional rules, formulas, and rich field
	 * formats apply immediately without restarting Obsidian or being overwritten
	 * by stale in-memory state.
	 */
	override async onExternalSettingsChange(): Promise<void> {
		const incoming = parseData(await this.loadData());
		const local = this.unflushed();
		const merged = mergeExternalData(
			{ settings: this.settings, files: this.files },
			incoming,
			local.settings,
			local.paths,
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
			name: t('cmdNewCsv'),
			callback: () => {
				const activeFolder = this.app.workspace.getActiveFile()?.parent?.path ?? '';
				void createNewCsvFile(this.app, activeFolder);
			},
		});

		this.addCommand({
			id: 'table-to-csv-file',
			name: t('cmdTableToCsv'),
			editorCheckCallback: (checking, editor, context) => {
				if (checking) return hasTableAtCursor(editor);
				void tableToCsvFile(this.app, editor, context);
				return true;
			},
		});

		this.addCommand({
			id: 'add-row',
			name: t('cmdAddRow'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view || view.readOnly) return false;
				if (!checking) view.openAddRow();
				return true;
			},
		});

		this.addCommand({
			id: 'focus-search',
			name: t('cmdSearch'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.focusSearch();
				return true;
			},
		});

		this.addCommand({
			id: 'find-and-replace',
			name: t('cmdFindReplace'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view || view.readOnly) return false;
				if (!checking) void view.openFindReplace();
				return true;
			},
		});

		this.addCommand({
			id: 'remove-duplicates',
			name: t('cmdRemoveDuplicates'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view || view.readOnly) return false;
				if (!checking) void view.openDedupe();
				return true;
			},
		});

		this.addCommand({
			id: 'keyboard-shortcuts',
			name: t('cmdShortcuts'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.openShortcuts();
				return true;
			},
		});

		this.addCommand({
			id: 'fill-down',
			name: t('cmdFillDown'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view || view.readOnly) return false;
				if (!checking) view.fillDown();
				return true;
			},
		});

		this.addCommand({
			id: 'jump-to-row',
			name: t('cmdJumpRow'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.openJumpToRow();
				return true;
			},
		});

		this.addCommand({
			id: 'jump-to-column',
			name: t('cmdJumpColumn'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.openJumpToColumn();
				return true;
			},
		});

		this.addCommand({
			id: 'export-filtered-csv',
			name: t('cmdExportFiltered'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) void view.exportFilteredToCsv();
				return true;
			},
		});

		this.addCommand({
			id: 'copy-filtered-markdown',
			name: t('cmdCopyFilteredMarkdown'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) void view.copyFilteredAsMarkdown();
				return true;
			},
		});

		this.addCommand({
			id: 'switch-table-view',
			name: t('cmdTableView'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.setMode('grid');
				return true;
			},
		});

		this.addCommand({
			id: 'switch-gallery-view',
			name: t('cmdGalleryView'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.setMode('gallery');
				return true;
			},
		});

		this.addCommand({
			id: 'switch-board-view',
			name: t('cmdBoardView'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.setMode('board');
				return true;
			},
		});

		this.addCommand({
			id: 'switch-chart-view',
			name: t('cmdChartView'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.setMode('chart');
				return true;
			},
		});

		this.addCommand({
			id: 'conditional-rules',
			name: t('cmdConditional'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.openConditionalRules();
				return true;
			},
		});

		this.addCommand({
			id: 'toggle-gallery-view',
			name: t('cmdToggleGallery'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.toggleViewMode();
				return true;
			},
		});

		this.addCommand({
			id: 'toggle-row-inspector',
			name: t('cmdToggleInspector'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.toggleInspector();
				return true;
			},
		});

		this.addCommand({
			id: 'clear-filters',
			name: t('cmdClearFilters'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) view.clearFilters();
				return true;
			},
		});

		this.addCommand({
			id: 'copy-as-markdown',
			name: t('cmdCopyMarkdown'),
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CsvDeckView);
				if (!view) return false;
				if (!checking) void view.copyAsMarkdown();
				return true;
			},
		});

		this.addCommand({
			id: 'toggle-source',
			name: t('cmdToggleSource'),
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

	/**
	 * Writes `data.json`. What is being written stays marked as unflushed until
	 * the write has landed: a sync from another device can arrive in between,
	 * read the file as it was before, and must not be taken as newer than this.
	 * A write that fails keeps its marks, so the next save tries it again.
	 */
	private async persist(): Promise<void> {
		const batch = { settings: this.dirtySettings, paths: new Set(this.dirtyPaths) };
		this.dirtySettings = false;
		this.dirtyPaths.clear();
		this.flushing.add(batch);
		try {
			await this.saveData({ settings: this.settings, files: this.files });
			this.saveFailed = false;
		} catch (error) {
			if (batch.settings) this.dirtySettings = true;
			for (const path of batch.paths) this.dirtyPaths.add(path);
			this.dataDirty = true;
			console.error('[csv-deck] could not write data.json', error);
			// Once, not on every sort and resize until the disk comes back.
			if (!this.saveFailed) new Notice(t('saveDataFailedNotice'));
			this.saveFailed = true;
		} finally {
			this.flushing.delete(batch);
		}
	}

	/** Settings or paths changed here that `data.json` on disk may not hold yet. */
	private unflushed(): { settings: boolean; paths: Set<string> } {
		let settings = this.dirtySettings;
		const paths = new Set(this.dirtyPaths);
		for (const batch of this.flushing) {
			settings ||= batch.settings;
			for (const path of batch.paths) paths.add(path);
		}
		return { settings, paths };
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

	saveViewState(path: string, changes: Partial<StoredViewState>, sender: CsvDeckView): void {
		if (!path) return;
		const previous = this.files[path] ?? toStored(emptyViewState());
		const merged = { ...previous, ...changes };
		const stored = this.settings.rememberViewState ? merged : nonLayoutStored(merged);
		// Re-inserted rather than updated in place, so insertion order is recency
		// order and `pruneFiles` can evict what has not been looked at in longest.
		delete this.files[path];
		if (!isDefaultState(stored)) this.files[path] = stored;
		pruneFiles(this.files);

		this.dirtyPaths.add(path);
		this.dataDirty = true;
		this.persistSoon();
		const shared = this.settings.rememberViewState
			? changes
			: changedSettings(nonLayoutStored(previous), stored);
		for (const { view } of this.app.workspace.getLeavesOfType(CSV_DECK_VIEW)) {
			if (view instanceof CsvDeckView && view !== sender && view.file?.path === path) {
				view.receiveViewChanges(shared);
			}
		}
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

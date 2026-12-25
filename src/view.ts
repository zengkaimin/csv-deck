import type { HoverParent, HoverPopover, Menu, TFile, WorkspaceLeaf } from 'obsidian';
import { Notice, Scope, TextFileView, debounce, setIcon, setTooltip } from 'obsidian';

import { copyText } from './clipboard.ts';
import { exportMatrixToCsvFile } from './commands.ts';
import type { CsvDocument } from './csv/document.ts';
import { parseCsv } from './csv/parse.ts';
import { serializeCsv, verifyRoundTrip } from './csv/serialize.ts';
import { editedText, textareaText } from './csv/textEdit.ts';
import { toMatrix } from './csv/model.ts';
import { History } from './history.ts';
import { t } from './i18n.ts';
import { ICONS } from './icons.ts';
import { toMarkdownTable } from './markdownTable.ts';
import { changedSettings, receiveSettings, toStored, type CsvDeckSettings, type StoredViewState } from './state.ts';
import { moveColumnSettings, type ColumnRename } from './table/columnRename.ts';
import { asElement, isTextEntry } from './table/dom.ts';
import { TableGrid } from './table/grid.ts';
import type { GridHost } from './table/grid.ts';
import type { ViewMode, ViewState } from './table/viewModel.ts';
import { emptyViewState } from './table/viewModel.ts';

export const CSV_DECK_VIEW = 'csv-deck-view';

/**
 * Where the plugin meets the file.
 *
 * `TextFileView` is a small enough surface to state in full: Obsidian hands us
 * the text in `setViewData`, asks for it back in `getViewData`, and does the
 * watching, the tab, the dirty state and the write itself. All the difficulty
 * is on our side of those two methods.
 *
 * The one rule the rest of the plugin depends on: **`getViewData()` must return
 * exactly what came in until the user changes something.** Obsidian calls it on
 * a debounce after any `requestSave()`, and a serialiser that reformats would
 * turn a glance at a file into a whole-file diff. `verifyRoundTrip` checks that
 * on open, and a file that fails it is shown but never written.
 */
export interface ViewHost {
	readonly settings: CsvDeckSettings;
	/** The view state saved for a path, or a fresh one. */
	viewStateFor(path: string): ViewState;
	/** Persist the view state for a path. Never touches the CSV. */
	saveViewState(path: string, changes: Partial<StoredViewState>, sender: CsvDeckView): void;
	/** Mirrors status bar info into Obsidian's native desktop status bar when this view is active. */
	updateStatusBar?(view: CsvDeckView, status: { text: string; selection: string | null }): void;
}

export class CsvDeckView extends TextFileView implements GridHost, HoverParent {
	hoverPopover: HoverPopover | null = null;
	private readonly host: ViewHost;
	private grid: TableGrid | null = null;
	private doc: CsvDocument | null = null;
	private state: ViewState = emptyViewState();
	private savedState = toStored(this.state);
	private history = new History<ColumnRename>('');
	/**
	 * What `doc` serialises to, kept so that the several readers of it per edit —
	 * the undo stack, the save, our own save coming back — share one pass over the
	 * whole file. Set from the text that was read when that round-trips, and on
	 * every change; null when it has to be worked out.
	 */
	private serialized: string | null = null;
	/** How the file quoted its fields when it was read, for when the setting is turned back on. */
	private detectedQuoteStyle: CsvDocument['quoteStyle'] = 'minimal';

	/** True when the file could not be round-tripped: shown, never written. */
	private unsafe = false;
	/** The plain text, shown instead of the table. */
	private source = false;
	private sourceEl: HTMLTextAreaElement | null = null;
	private sourceOriginal = '';
	// TextFileView automatically merges incoming text before setViewData when
	// marked dirty. Keep a source draft local during the same 2s idle interval
	// so we can offer both versions rather than silently merging conflicting CSV.
	private readonly saveSourceSoon = debounce(() => {
		if (this.sourceEl && this.sourceText() !== this.sourceOriginal) void this.save();
	}, 2000, true);
	private draftShelf!: HTMLElement;

	private tableRoot!: HTMLElement;
	private sourceRoot!: HTMLElement;
	private sourceToggle: HTMLElement | null = null;
	private lastStatus: { text: string; selection: string | null } = { text: '', selection: null };

	constructor(leaf: WorkspaceLeaf, host: ViewHost) {
		super(leaf);
		this.host = host;
	}

	// ------------------------------------------------------------ Obsidian's

	override getViewType(): string {
		return CSV_DECK_VIEW;
	}

	override getIcon(): string {
		return ICONS.brand;
	}

	override getDisplayText(): string {
		return this.file?.basename ?? 'CSV';
	}

	/**
	 * A textarea normalizes line endings. Reconcile it with the bytes it was given.
	 */
	override getViewData(): string {
		if (this.source && this.sourceEl) return this.sourceText();
		return this.doc ? this.currentText(this.doc) : this.data;
	}

	private sourceText(): string {
		return this.sourceEl ? editedText(this.sourceOriginal, this.sourceEl.value, this.doc?.eol) : this.data;
	}

	override async save(clear?: boolean): Promise<void> {
		const source = this.sourceEl;
		const baseline = this.sourceOriginal;
		if (source) this.saveSourceSoon.cancel();
		await super.save(clear);
		if (source && source === this.sourceEl && this.doc && baseline === this.sourceOriginal) {
			this.sourceOriginal = this.data;
		}
	}

	override async onUnloadFile(file: TFile): Promise<void> {
		this.saveSourceSoon.cancel();
		this.grid?.commitPendingEdits();
		// The host only flushes dirty views on close. Include a draft typed just before switching tabs.
		if (this.sourceEl && this.sourceText() !== this.sourceOriginal) this.requestSave();
		await super.onUnloadFile(file);
	}

	private currentText(doc: CsvDocument): string {
		this.serialized ??= serializeCsv(doc);
		return this.serialized;
	}

	override setViewData(data: string, clear: boolean): void {
		// Our own save comes back around as a change to the file. Rebuilding then
		// would throw away the selection, the scroll position and the undo stack
		// on every autosave, so an identical document is left alone.
		if (!clear && this.doc && data === this.currentText(this.doc) && (!this.sourceEl || data === this.sourceOriginal)) {
			this.data = data;
			return;
		}

		// The same file with different contents: a sync, another pane on it, a
		// script, or the text editor here. Nothing about how it is being looked at
		// has changed, so the search, the sort and the cell the cursor is on stay
		// as they are instead of going back to what was last saved.
		const reloaded = !clear && this.doc !== null;
		if (reloaded && this.source && this.sourceEl) {
			this.saveSourceSoon.cancel();
			const draft = this.sourceText();
			if (draft !== this.sourceOriginal && draft !== data) this.keepDraft(t('editAsText'), draft, data);
		}

		if (clear) this.clear();
		this.data = data;

		this.doc = this.read(data);
		this.history.reset(data);

		if (this.unsafe) {
			// Loud, because it is the one condition under which the plugin will not
			// do the thing it exists to do.
			console.warn('[csv-deck] round-trip check failed, editing disabled for', this.file?.path);
		}

		if (!reloaded) {
			this.state = this.host.viewStateFor(this.file?.path ?? '');
			this.savedState = toStored(this.state);
		}
		if (this.source && this.sourceEl) {
			this.sourceOriginal = data;
			if (this.sourceEl.value !== textareaText(data)) this.sourceEl.value = data;
		}
		this.grid?.setDocument(this.doc, this.state, reloaded);
		this.updateSourceToggle();
	}

	/**
	 * Parse, check, and settle the one thing that is a setting rather than a
	 * property of the file: whether a file that quotes everything keeps doing so
	 * for the fields we add to it.
	 */
	private read(data: string): CsvDocument {
		const doc = parseCsv(data);
		this.unsafe = !verifyRoundTrip(data, doc);
		this.serialized = this.unsafe ? null : data;
		this.detectedQuoteStyle = doc.quoteStyle;
		if (!this.host.settings.preserveQuoteStyle) doc.quoteStyle = 'minimal';
		return doc;
	}

	/**
	 * Re-renders with the current settings. Changes nothing about the file, and
	 * pointedly does not go back through `read`: that would recompute `unsafe`
	 * against text this view produced, which always round-trips, and a file that
	 * opened read-only would quietly become editable.
	 */
	refresh(): void {
		if (this.doc) this.doc.quoteStyle = this.host.settings.preserveQuoteStyle ? this.detectedQuoteStyle : 'minimal';
		this.grid?.setDocument(this.doc, this.state);
	}

	/**
	 * Reloads this file's persisted view state from `data.json` (e.g. after an
	 * external multi-device sync or a settings reset) while keeping the
	 * session-only search box intact.
	 */
	reloadViewState(): void {
		const path = this.file?.path ?? '';
		if (!path) return;
		const search = this.state.search;
		this.state = this.host.viewStateFor(path);
		this.savedState = toStored(this.state);
		this.state.search = search;
		if (this.doc) this.doc.quoteStyle = this.host.settings.preserveQuoteStyle ? this.detectedQuoteStyle : 'minimal';
		this.grid?.setDocument(this.doc, this.state, true);
	}

	override clear(): void {
		this.saveSourceSoon.cancel();
		this.draftShelf?.empty();
		this.sourceOriginal = '';
		if (this.sourceEl) this.sourceEl.value = '';
		this.data = '';
		this.doc = null;
		this.serialized = null;
		this.unsafe = false;
		this.state = emptyViewState();
		this.savedState = toStored(this.state);
		this.history.reset('');
		this.grid?.setDocument(null, this.state);
	}

	override async onOpen(): Promise<void> {
		this.contentEl.addClass('csv-deck-view');
		this.draftShelf = this.contentEl.createDiv({ cls: 'csv-deck-drafts', attr: { 'aria-live': 'polite' } });
		this.tableRoot = this.contentEl.createDiv({ cls: 'csv-deck-mount' });
		this.sourceRoot = this.contentEl.createDiv({ cls: 'csv-deck-source' });
		this.sourceRoot.toggleClass('is-hidden', true);

		this.grid = new TableGrid(this.tableRoot, this, this.state);
		this.grid.setDocument(this.doc, this.state);

		this.addActions();
		this.registerShortcuts();
	}

	/** Obsidian's own hook for "this pane is a different size now". */
	override onResize(): void {
		this.grid?.onResize();
	}

	override async onClose(): Promise<void> {
		this.saveSourceSoon.cancel();
		// FileView unloads the open file here when a different view replaces this leaf.
		await super.onClose();
		this.grid?.destroy();
		this.grid = null;
		this.contentEl.empty();
	}

	override onPaneMenu(menu: Menu, source: string): void {
		super.onPaneMenu(menu, source);
		if (source !== 'more-options' && source !== 'tab-header') return;

		const grid = this.grid;
		const mode = grid?.currentMode() ?? 'grid';

		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(t('tableView'))
				.setIcon(ICONS.table)
				.setChecked(!this.source && mode === 'grid')
				.onClick(() => this.setMode('grid')),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('galleryView'))
				.setIcon(ICONS.gallery)
				.setChecked(!this.source && mode === 'gallery')
				.onClick(() => this.setMode('gallery')),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('boardView'))
				.setIcon(ICONS.board)
				.setChecked(!this.source && mode === 'board')
				.onClick(() => this.setMode('board')),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('chartView'))
				.setIcon(ICONS.chart)
				.setChecked(!this.source && mode === 'chart')
				.onClick(() => this.setMode('chart')),
		);

		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(t('conditionalRules'))
				.setIcon(ICONS.palette)
				.onClick(() => this.openConditionalRules()),
		);
		menu.addItem((item) =>
			item
				.setTitle(grid?.isInspectorOpen() ? t('hideInspector') : t('showInspector'))
				.setIcon(ICONS.panel)
				.onClick(() => this.toggleInspector()),
		);
		if (!this.unsafe) {
			menu.addItem((item) =>
				item
					.setTitle(t('addRow'))
					.setIcon(ICONS.plus)
					.onClick(() => this.openAddRow()),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('findAndReplace'))
					.setIcon(ICONS.search)
					.onClick(() => void this.openFindReplace()),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('removeDuplicates'))
					.setIcon(ICONS.filter)
					.onClick(() => void this.openDedupe()),
			);
		}
		menu.addItem((item) =>
			item
				.setTitle(t('jumpToRow'))
				.setIcon(ICONS.inspect)
				.onClick(() => this.openJumpToRow()),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('jumpToColumn'))
				.setIcon(ICONS.fields)
				.onClick(() => this.openJumpToColumn()),
		);
		if (grid?.hasActiveFilters()) {
			menu.addItem((item) =>
				item
					.setTitle(t('clearFilters'))
					.setIcon(ICONS.filter)
					.onClick(() => this.clearFilters()),
			);
		}
		if (grid?.hasActiveSort()) {
			menu.addItem((item) =>
				item
					.setTitle(t('clearSort'))
					.setIcon(ICONS.sort)
					.onClick(() => grid.clearSort()),
			);
		}

		menu.addSeparator();
		if (grid?.hasActiveFilters() || grid?.hasActiveSort()) {
			menu.addItem((item) =>
				item
					.setTitle(t('exportFilteredCsv'))
					.setIcon(ICONS.table)
					.onClick(() => void this.exportFilteredToCsv()),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('copyFilteredMarkdown'))
					.setIcon(ICONS.markdown)
					.onClick(() => void this.copyFilteredAsMarkdown()),
			);
		}
		menu.addItem((item) =>
			item
				.setTitle(t('copyAsMarkdown'))
				.setIcon(ICONS.markdown)
				.onClick(() => void this.copyAsMarkdown()),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('keyboardShortcuts'))
				.setIcon(ICONS.sliders)
				.onClick(() => this.openShortcuts()),
		);
		menu.addItem((item) =>
			item
				.setTitle(this.source ? t('backToTable') : t('editAsText'))
				.setIcon(this.source ? ICONS.table : ICONS.source)
				.onClick(() => this.toggleSource()),
		);
	}

	// -------------------------------------------------------------- GridHost

	get component(): this {
		return this;
	}

	get hoverParent(): HoverParent {
		return this;
	}

	get hoverSource(): string {
		return CSV_DECK_VIEW;
	}

	get settings(): CsvDeckSettings {
		return this.host.settings;
	}

	get readOnly(): boolean {
		return this.unsafe;
	}

	get sourcePath(): string {
		return this.file?.path ?? '';
	}

	/** Recoverable until explicitly dismissed or the tab changes file. Never written into the CSV. */
	keepDraft(label: string, draft: string, current: string): void {
		const panel = this.draftShelf.createEl('details', { cls: 'csv-deck-draft', attr: { open: '' } });
		panel.createEl('summary', { text: `${label} · ${t('draftConflict')}` });
		const fields = panel.createDiv({ cls: 'csv-deck-draft-fields' });
		for (const [title, text] of [[t('draftValue'), draft], [t('currentValue'), current]] as const) {
			const area = fields.createEl('label', { text: title }).createEl('textarea', { attr: { rows: 2, readonly: '' } });
			area.value = text;
		}
		const actions = panel.createDiv({ cls: 'csv-deck-draft-actions' });
		actions.createEl('button', { text: t('copyDraft'), cls: 'mod-cta' })
			.addEventListener('click', () => void copyText(draft, t('draftCopied')));
		actions.createEl('button', { text: t('dismissDraft') }).addEventListener('click', () => panel.remove());
	}

	onDocumentChange(rename?: ColumnRename): void {
		if (this.unsafe || !this.doc) return;
		this.serialized = serializeCsv(this.doc);
		this.history.push(this.serialized, rename);
		this.requestSave();
	}

	onViewStateChange(): void {
		const path = this.file?.path;
		if (!path) return;
		const next = toStored(this.state);
		const changes = changedSettings(this.savedState, next);
		this.savedState = next;
		if (Object.keys(changes).length) this.host.saveViewState(path, changes, this);
	}

	receiveViewChanges(changes: Partial<StoredViewState>): void {
		if (!receiveSettings(this.state, changes)) return;
		this.savedState = toStored(this.state);
		this.grid?.syncSharedSettings(changes);
	}

	onExportFiltered(): void {
		void this.exportFilteredToCsv();
	}

	onStatusChange(status: { text: string; selection: string | null }): void {
		this.lastStatus = status;
		this.host.updateStatusBar?.(this, status);
	}

	getStatusSummary(): { text: string; selection: string | null } {
		return this.source ? { text: '', selection: null } : this.lastStatus;
	}

	// --------------------------------------------------------------- actions

	private addActions(): void {
		this.sourceToggle = this.addAction(ICONS.source, t('editAsText'), () => {
			this.toggleSource();
		});
		this.addAction(ICONS.markdown, t('copyAsMarkdown'), () => {
			void this.copyAsMarkdown();
		});
		this.updateSourceToggle();
	}

	private registerShortcuts(): void {
		// A scope of this view's own: Obsidian's undo belongs to the editor, and
		// there is no editor here to give it to. In source mode there is, and the
		// textarea's own undo is better than ours — hence the pass-through.
		const scope = new Scope(this.app.scope);
		this.scope = scope;

		scope.register(['Mod'], 'z', (event) => {
			if (this.source || isEditingText(event)) return true;
			event.preventDefault();
			this.applyHistory(true);
			return false;
		});
		scope.register(['Mod'], 'f', (event) => {
			if (this.source) return true;
			event.preventDefault();
			this.grid?.focusSearch();
			return false;
		});
		scope.register(['Mod'], 'h', (event) => {
			if (this.source || this.unsafe) return true;
			event.preventDefault();
			void this.openFindReplace();
			return false;
		});
		scope.register(['Mod'], 'g', (event) => {
			if (this.source) return true;
			event.preventDefault();
			this.openJumpToRow();
			return false;
		});
		scope.register(['Mod', 'Shift'], 'g', (event) => {
			if (this.source) return true;
			event.preventDefault();
			this.openJumpToColumn();
			return false;
		});
		scope.register(['Mod'], 'd', (event) => {
			if (this.source || this.unsafe) return true;
			if (this.grid?.fillDown()) {
				event.preventDefault();
				return false;
			}
			return true;
		});
		for (const key of ['ArrowDown', 'ArrowUp'] as const) {
			scope.register([], key, (event) => {
				if (this.source) return true;
				const target = asElement(event.target);
				if (isTextEntry(target) || target?.isContentEditable) return true;
				if (target && this.contentEl.contains(target)) return true;
				if (target && target !== this.contentEl.doc.body && !this.containerEl.contains(target)) return true;
				if (this.grid?.focusAndStep(key)) {
					event.preventDefault();
					return false;
				}
				return true;
			});
		}
		scope.register(['Mod'], 'Enter', (event) => event.isComposing || this.source || !this.grid?.fillShortcut());
		scope.register(['Mod', 'Shift'], 'z', (event) => {
			if (this.source || isEditingText(event)) return true;
			event.preventDefault();
			this.applyHistory(false);
			return false;
		});
	}

	private applyHistory(undo: boolean): void {
		const migrate = (change: ColumnRename) => {
			if (moveColumnSettings(this.state, change, undo)) new Notice(t('duplicateFormulaTarget'));
			this.onViewStateChange();
		};
		const text = undo ? this.history.undo(migrate) : this.history.redo(migrate);
		if (text === null) {
			new Notice(t('nothingToUndo'));
			return;
		}
		this.data = text;
		this.doc = this.read(text);
		this.grid?.setDocument(this.doc, this.state, true);
		this.grid?.focus();
		this.requestSave();
	}

	/**
	 * The escape hatch. A file the table cannot parse cleanly is still a text
	 * file, and repairing it should not mean finding another editor — least of
	 * all on a phone, where there may not be one.
	 */
	toggleSource(): void {
		this.source = !this.source;

		if (this.source) {
			this.grid?.commitPendingEdits();
			// Whatever the table has done so far is what the textarea starts from.
			const text = this.doc ? this.currentText(this.doc) : this.data;
			this.sourceOriginal = text;
			this.sourceRoot.empty();
			const area = this.sourceRoot.createEl('textarea', {
				cls: 'csv-deck-source-area',
				attr: { spellcheck: 'false' },
			});
			area.value = text;
			this.sourceEl = area;
			area.addEventListener('input', () => this.saveSourceSoon());
		} else {
			this.saveSourceSoon.cancel();
			const text = this.sourceText();
			const changed = text !== this.sourceOriginal;
			this.sourceOriginal = '';
			this.sourceEl = null;
			this.sourceRoot.empty();
			// A source autosave may already have reached disk while the grid was hidden.
			if (!this.doc || text !== this.currentText(this.doc)) this.setViewData(text, false);
			if (changed) this.requestSave();
		}

		this.tableRoot.toggleClass('is-hidden', this.source);
		this.sourceRoot.toggleClass('is-hidden', !this.source);
		this.sourceEl?.focus();
		this.updateSourceToggle();
		this.host.updateStatusBar?.(this, this.getStatusSummary());
	}

	fillDown(): void {
		if (this.source || this.unsafe) return;
		this.grid?.fillDown();
	}

	toggleInspector(): void {
		if (this.source) this.toggleSource();
		this.grid?.toggleInspector();
	}

	toggleViewMode(): void {
		if (this.source) this.toggleSource();
		this.grid?.toggleViewMode();
	}

	setMode(mode: ViewMode): void {
		if (this.source) this.toggleSource();
		this.grid?.setMode(mode);
	}

	openConditionalRules(): void {
		if (this.source) this.toggleSource();
		this.grid?.openConditionalRules();
	}

	openAddRow(): void {
		if (this.source) this.toggleSource();
		this.grid?.openAddRow();
	}

	focusSearch(): void {
		if (this.source) this.toggleSource();
		this.grid?.focusSearch();
	}

	clearFilters(): void {
		if (this.source) this.toggleSource();
		this.grid?.clearFilters();
	}

	async openFindReplace(): Promise<void> {
		if (this.source) this.toggleSource();
		await this.grid?.openFindReplace();
	}

	async openDedupe(): Promise<void> {
		if (this.source) this.toggleSource();
		await this.grid?.openDedupe();
	}

	openShortcuts(): void {
		this.grid?.openShortcuts();
	}

	openJumpToRow(): void {
		if (this.source) this.toggleSource();
		this.grid?.openJumpToRow();
	}

	openJumpToColumn(): void {
		if (this.source) this.toggleSource();
		this.grid?.openJumpToColumn();
	}

	async exportFilteredToCsv(): Promise<void> {
		if (!this.doc || !this.grid) return;
		if (this.grid.hasMissingFilter()) {
			new Notice(t('missingFilter'));
			return;
		}
		const matrix = this.grid.filteredMatrix(false);
		if (matrix.length <= 1) {
			new Notice(t('noRowsMatch'));
			return;
		}
		const folderPath = this.file?.parent?.path ?? '';
		const base = this.file ? `${this.file.basename}-filtered` : 'filtered';
		await exportMatrixToCsvFile(this.app, matrix, {
			folderPath,
			defaultBaseName: base,
			dialect: this.doc,
		});
	}

	async copyFilteredAsMarkdown(): Promise<void> {
		if (!this.grid) return;
		if (this.grid.hasMissingFilter()) {
			new Notice(t('missingFilter'));
			return;
		}
		const matrix = this.grid.filteredMatrix(true);
		if (matrix.length <= 1) {
			new Notice(t('noRowsMatch'));
			return;
		}
		await copyText(toMarkdownTable(matrix), t('copiedMarkdownNotice'));
	}

	private updateSourceToggle(): void {
		const button = this.sourceToggle;
		if (!button) return;
		setIcon(button, this.source ? ICONS.table : ICONS.source);
		setTooltip(button, this.source ? t('backToTable') : t('editAsText'));
		button.toggleClass('is-active', this.source);
	}

	async copyAsMarkdown(): Promise<void> {
		if (!this.doc || this.doc.rows.length === 0) {
			new Notice(t('fileEmpty'));
			return;
		}
		await copyText(toMarkdownTable(toMatrix(this.doc)), t('copiedMarkdownNotice'));
	}
}

function isEditingText(event: KeyboardEvent): boolean {
	return event.isComposing || isTextEntry(event.target) || !!asElement(event.target)?.isContentEditable;
}

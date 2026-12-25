import type { App, Component, HoverParent } from 'obsidian';
import { Keymap, Menu, Notice, Platform, SearchComponent, setIcon, setTooltip } from 'obsidian';

import { copyText } from '../clipboard.ts';
import type { CsvDocument, CsvWarningKind } from '../csv/document.ts';
import { cellValue, columnCount, headerValues } from '../csv/document.ts';
import {
	deleteColumn,
	deleteRows,
	duplicateRow,
	emptyRow,
	insertColumn,
	insertRow,
	moveColumn,
	renameColumn,
	reorderRows,
	setCell,
} from '../csv/model.ts';
import { COLUMN_TYPES } from '../csv/types.ts';
import { canResumeEdit, editedText, textareaText } from '../csv/textEdit.ts';
import type { ColumnType } from '../csv/types.ts';
import {
	columnLabel,
	columnTypeLabel,
	formatBulkEditNotice,
	formatColCount,
	formatDedupeNotice,
	formatDeleteColumnMessage,
	formatDeleteRowsMessage,
	formatDeleteRowsTitle,
	formatFilterCount,
	formatHiddenCount,
	formatMatchCount,
	formatPasteClippedNotice,
	formatPasteSkippedNotice,
	formatReplacedNotice,
	formatRowCount,
	formatRowNumber,
	formatRowsWrittenNotice,
	formatSortCount,
	formatTrimNotice,
	formatWarningWhere,
	formatWriteSortMessage,
	linkHint,
	summaryMenuLabel,
	summaryShortLabel,
	t,
} from '../i18n.ts';
import type { MessageKey } from '../i18n.ts';
import { ICONS } from '../icons.ts';
import { confirm, formulaPrompt, prompt } from '../modals.ts';
import type { CsvDeckSettings } from '../state.ts';
import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH } from '../state.ts';
import { BatchPreview, type BatchSource, sameColumns } from './batchPreview.ts';
import { BoardView } from './board.ts';
import { CellSuggest } from './cellSuggest.ts';
import { ChartView } from './chartView.ts';
import { moveColumnSettings, planColumnRename, sameFormulaTargets, type ColumnRename } from './columnRename.ts';
import { openConditionalRulesModal } from './conditionalModal.ts';
import { asElement } from './dom.ts';
import { promptCreateRow } from './createRowModal.ts';
import { promptBulkEdit, promptDedupeRows } from './dataCleanModal.ts';
import { planBulkEditColumn, planTrimColumn } from './dataCleanModel.ts';
import { FieldPicker } from './fieldPicker.ts';
import type { BooleanWords } from './fields.ts';
import { booleanWords, columnOptions, isTicked, isUrl, toggledValue } from './fields.ts';
import { compileFilter } from './filter.ts';
import { FilterBuilder } from './filterBuilder.ts';
import { composeFilterExpression } from './filterBuilderModel.ts';
import { promptFindReplace } from './findReplaceModal.ts';
import { GalleryView } from './gallery.ts';
import { RowInspector, appendHighlighted } from './inspector.ts';
import { isValidBodyRow, resolveInspectedRow } from './inspectorModel.ts';
import { openJumpToColumnModal, openJumpToRowModal } from './jumpModal.ts';
import { NoteSuggest } from './noteSuggest.ts';
import type { CellRef, CellWrite, RangeArea } from './range.ts';
import { cellCount, parseTsv, planPaste, rangeArea, rowSpan, toTsv } from './range.ts';
import type { CompiledRule, FieldFormat } from './richFields.ts';
import {
	compileConditionalRules,
	matchCellRuleTone,
	matchRowRuleTone,
	multiSelectOptions,
	parseMultiSelect,
	resolveOptionTone,
	toggleMultiSelectValue,
} from './richFields.ts';
import { renderRichValue } from './richRender.ts';
import { openRowToNoteModal } from './rowToNoteModal.ts';
import { openShortcutsModal } from './shortcutsModal.ts';
import type { Summary } from './summary.ts';
import { NUMERIC_SUMMARIES, SUMMARIES, summarize } from './summary.ts';
import type { DisplayItem, RowGroup, SelectionStats } from './viewHelpers.ts';
import {
	PILL_TONES,
	ROW_DENSITIES,
	autoFitColumnWidth,
	buildGroupedDisplay,
	buildGroups,
	densitySpec,
	extractLinks,
	rowWindow,
	splitWikilinkRuns,
	summarizeSelection,
	viewportHeight,
	visibleColumnsOf,
	wikilinkFromDropText,
} from './viewHelpers.ts';
import type { Column, RowDensity, SortState, TableModel, ViewMode, ViewState } from './viewModel.ts';
import {
	CELL_ERROR,
	activeFilters,
	addToSort,
	afterDelete,
	afterInsert,
	afterMove,
	ModelCache,
	emptyModel,
	hasMissingFilter,
	isFiltering,
	nextSort,
	remapSort,
	sortRank,
	sortedOrder,
} from './viewModel.ts';

/**
 * The table.
 *
 * Three things shape everything here.
 *
 * Rows are a fixed height, which is what lets a file of any size render only
 * the rows on screen — a hundred `<tr>` between two spacers, however many rows
 * the file has.
 *
 * Every row is identified by its index in the *document*, never by where it
 * sits on screen. A sort changes what is above what, and an operation meaning
 * "the row below this one" would otherwise act somewhere else in the file.
 *
 * And every listener is delegated to a container that outlives the render. A
 * virtualised grid throws its rows away constantly; registering a handler per
 * cell would hand the view a growing pile of references to elements that are
 * no longer in the document.
 */

/** What each thing the parser can warn about is called on screen. */
const WARNING_TEXT: Record<CsvWarningKind, MessageKey> = { 'unclosed-quote': 'csvUnclosedQuote' };

const ROW_NUMBER_WIDTH = 56;
const VIEW_OPTIONS: Record<ViewMode, { icon: string; label: MessageKey }> = {
	grid: { icon: ICONS.table, label: 'tableView' },
	gallery: { icon: ICONS.gallery, label: 'galleryView' },
	board: { icon: ICONS.board, label: 'boardView' },
	chart: { icon: ICONS.chart, label: 'chartView' },
};
/** Rows rendered above and below the viewport, so a flick does not show a gap. */
const OVERSCAN = 8;
/** The widest table whose rows are drawn whole. Past this, a row is the columns in view. */
const COLUMN_WINDOW_MIN = 30;
/** Columns drawn to either side of the ones in view, so a sideways flick does not show a gap. */
const COLUMN_OVERSCAN = 4;
/** How far a pointer must travel on a resize handle before it counts as a drag. */
const RESIZE_SLOP = 5;
/** The furthest a drag past the edge of the table scrolls it in one frame. */
const DRAG_SCROLL_MAX = 40;
/** Cmd on a Mac, where Ctrl with a click is a right-click; Ctrl elsewhere. */
const linkKey = (event: MouseEvent): boolean => (Platform.isMacOS ? event.metaKey : event.ctrlKey);
/** What Shift with each key does to the far corner of a range: rows down, columns across. */
const SHIFT_STEPS: Partial<Record<string, { rows: number; columns: -1 | 0 | 1; page?: true }>> = {
	ArrowDown: { rows: 1, columns: 0 },
	ArrowUp: { rows: -1, columns: 0 },
	ArrowRight: { rows: 0, columns: 1 },
	ArrowLeft: { rows: 0, columns: -1 },
	PageDown: { rows: 1, columns: 0, page: true },
	PageUp: { rows: -1, columns: 0, page: true },
};
/** How long a finger has to stay put on a row before the row menu opens. */
const LONG_PRESS_MS = 500;
/** How far it may drift in that time and still be a press rather than a scroll. */
const LONG_PRESS_SLOP = 10;
/** The largest range whose sum is worked out on every step of selecting it. */
const LIVE_STATS_CELLS = 20_000;
/** How long a larger range has to hold still before its sum is. */
const STATS_SETTLE_MS = 160;

export interface GridHost {
	readonly app: App;
	/** The view, so DOM listeners are cleaned up when the tab closes. */
	readonly component: Component;
	readonly hoverParent: HoverParent;
	readonly hoverSource: string;
	readonly settings: CsvDeckSettings;
	/** True when the file could not be round-tripped and must not be written. */
	readonly readOnly: boolean;
	/** Vault path of the open CSV file, for resolving `[[wikilinks]]`. */
	readonly sourcePath: string;
	/** The document was mutated: save it, and record it for undo. */
	onDocumentChange(rename?: ColumnRename): void;
	keepDraft(label: string, value: string, current: string): void;
	/** Sort, filters, widths or pinning changed: persist them, write nothing. */
	onViewStateChange(): void;
	/** Optional callback to export the currently filtered rows as a new CSV file. */
	onExportFiltered?(): void;
	/** Optional callback to mirror status text into Obsidian's native desktop status bar. */
	onStatusChange?(status: { text: string; selection: string | null }): void;
}

/** What every row of one body render shares, worked out once for all of them. */
interface RowPass {
	columns: readonly Column[];
	/** How many of them, from the left, are pinned and so drawn in every row. */
	pinned: number;
	/** The scrolling columns each row draws, by visible position. */
	span: ColumnSpan;
	/** Where each pinned column comes to rest, by visible position; null for one that scrolls. */
	offsets: (number | null)[];
	pills: ReadonlySet<string>;
	/** The columns, by index, whose cells are drawn as checkboxes. */
	checks: ReadonlySet<number>;
	search: string;
	/** The rows and columns of the selected range, when it is more than one cell. */
	range: { rows: ReadonlySet<number>; columns: ReadonlySet<number> } | null;
}

/** A run of columns by visible position, `last` not included. */
interface ColumnSpan {
	first: number;
	last: number;
}

/** A row standing in for the rows above or below the window, sized through its one cell. */
interface Spacer {
	row: HTMLElement;
	cell: HTMLElement;
}

export class TableGrid {
	private readonly root: HTMLElement;
	private readonly host: GridHost;

	private doc: CsvDocument | null = null;
	private state: ViewState;
	private model: TableModel = emptyModel();

	private toolbarEl!: HTMLElement;
	private activeFiltersBarEl!: HTMLElement;
	private gridModeBtn!: HTMLElement;
	private galleryModeBtn!: HTMLElement;
	private boardModeBtn!: HTMLElement;
	private chartModeBtn!: HTMLElement;
	private mobileMetaEl!: HTMLButtonElement;
	private mobileSearchBtn!: HTMLElement;
	private mobileToolsBtn!: HTMLElement;
	private mobileToolsBadgeEl!: HTMLElement;
	private mobileFilterBtn!: HTMLElement;
	private mobileViewBtn!: HTMLElement;
	private mobileViewIcon!: HTMLElement;
	private mobileAddBtn!: HTMLElement;
	private searchComp!: SearchComponent;
	private searchEl!: HTMLInputElement;
	private searchCountEl!: HTMLElement;
	/** Airtable-style view bar pills. */
	private fieldsEl!: HTMLElement;
	private fieldsIconEl!: HTMLElement;
	private fieldsLabelEl!: HTMLElement;
	private filterEl!: HTMLElement;
	private filterLabelEl!: HTMLElement;
	private groupEl!: HTMLElement;
	private groupLabelEl!: HTMLElement;
	private sortEl!: HTMLElement;
	private sortLabelEl!: HTMLElement;
	private densityEl!: HTMLElement;
	private rulesBtn!: HTMLElement;
	private summaryBtn!: HTMLElement;
	/** The right-hand row card inspector toggle. */
	private inspectorBtn!: HTMLElement;
	/** Only shown while a sort is on: there is nothing to write otherwise. */
	private writeSortEl!: HTMLElement;
	/** Holds the scrollable table/gallery/board/chart and the docked/overlay row inspector beside it. */
	private workspaceEl!: HTMLElement;
	private scrollEl!: HTMLElement;
	private gallery!: GalleryView;
	private board!: BoardView;
	private chart!: ChartView;
	private fieldPicker!: FieldPicker;
	private filterBuilder!: FilterBuilder;
	private inspector!: RowInspector;
	private tableEl!: HTMLElement;
	private colgroupEl!: HTMLElement;
	private headEl!: HTMLElement;
	private bodyEl!: HTMLElement;
	/** The summary row. Present in the DOM even when empty of summaries. */
	private footEl!: HTMLElement;
	/** The "this file is empty" message, beside the table rather than in it. */
	private emptyEl!: HTMLElement;
	private statusEl!: HTMLElement;
	private noticeEl!: HTMLElement;

	private showFilters = false;
	private showSummary = false;
	private showInspector = false;
	/** Compiled conditional formatting rules for the current render pass. */
	private compiledRules: CompiledRule[] = [];
	/** Session-only auto-fit widths (double-click resize handle) — never written to data.json. */
	private readonly sessionWidths = new Map<string, number>();
	private mobileSearchOpen = false;
	private mobileToolsOpen = false;
	private inspectedRow: number | null = null;
	private displayItems: DisplayItem[] = [];
	/** The rows of `displayItems` in the order shown, and where each one sits. Both last as long as it does. */
	private rowOrder: number[] | null = null;
	private rowPositions: Map<number, number> | null = null;
	/** The sum and average of the last range they were worked out for. */
	private rangeStats: { order: readonly number[]; key: string; stats: SelectionStats } | null = null;
	/** A range too large to total on every step of selecting it, waiting for the selection to stop moving. */
	private statsTimer: number | null = null;
	private groupColumn: Column | null = null;
	private readonly collapsedGroups = new Set<string>();
	private active: CellRef | null = null;
	private readonly selection = new Set<number>();
	/** The row a shift-click extends a selection from. */
	private anchor: number | null = null;
	/** The far corner of a range of cells that starts at `active`; null when only that cell is selected. */
	private rangeEnd: CellRef | null = null;
	/** Some rendered cell is marked as in a range, and has to be unmarked when the range ends. */
	private rangePainted = false;
	/** Ends a drag across cells: removes its window listeners and stops its scrolling. */
	private stopDrag: (() => void) | null = null;
	/** A textarea, not an input: a cell is allowed to contain a newline. */
	private editor: HTMLTextAreaElement | null = null;
	private editing: CellRef | null = null;
	/** The list of the column's values under the editor, in a column shown as pills. */
	private suggest: CellSuggest | null = null;
	/** Live `[[` Vault note autocomplete under the active cell editor. */
	private noteSuggest: NoteSuggest | null = null;
	/** Per column, what its values say about editing it; good for one version of the document. */
	private columnFacts = new Map<number, { version: number; options?: string[]; words?: BooleanWords }>();
	/** A long press opened the row menu, and the tap it ends with is not an edit. */
	private suppressTap = false;
	private windowStart = 0;
	private windowEnd = 0;
	/** The columns the rendered rows were drawn with. */
	private columnSpanDrawn: ColumnSpan = { first: 0, last: 0 };
	/** The rendered rows by display position, for a scroll to keep the ones still in view. */
	private rowEls = new Map<number, HTMLElement>();
	/** The two spacer rows around the window, kept so a scroll can resize them in place. */
	private spacers: { top: Spacer; bottom: Spacer } | null = null;
	/** The body shows the current model; false once something has rendered elsewhere instead. */
	private bodyFresh = false;
	/** A scroll waiting for the next frame to move the window. */
	private frame: number | null = null;
	/** A group header's summary chips, worked out once per model rather than once per scroll. */
	private readonly groupSummaries = new Map<string, { column: string; value: string }[]>();
	/** The row-inspect button, built once and copied into every row. */
	private inspectTemplate: HTMLElement | null = null;
	private readonly modelCache = new ModelCache();
	/**
	 * Counts the edits to `doc`, which is changed in place and so cannot say for
	 * itself that it is different. The model cache starts over whenever it moves.
	 */
	private docVersion = 0;

	constructor(root: HTMLElement, host: GridHost, state: ViewState) {
		this.root = root;
		this.host = host;
		this.state = state;
		this.buildChrome();
	}

	get rowHeight(): number {
		const spec = densitySpec(this.state.rowDensity);
		return Platform.isMobile ? spec.mobileHeight : spec.desktopHeight;
	}

	private get isGridMode(): boolean {
		return this.state.viewMode === 'grid';
	}

	private get isGalleryMode(): boolean {
		return this.state.viewMode === 'gallery';
	}

	private get isBoardMode(): boolean {
		return this.state.viewMode === 'board';
	}

	private get isChartMode(): boolean {
		return this.state.viewMode === 'chart';
	}

	private saveViewState(): void {
		this.host.onViewStateChange();
	}

	/** Another tab changed persisted settings. Keep the local cursor, search and scroll position. */
	syncSharedSettings(changes: Partial<ViewState>): void {
		const card = this.inspector.takeDraft();
		if (changes.sort || changes.filters || changes.hidden || changes.derived || changes.types || changes.groupBy !== undefined) {
			// The cells between two endpoints can change when a sibling tab reorders or hides rows.
			this.stopDrag?.();
			this.rangeEnd = null;
		}
		if (changes.filters || changes.derived) this.filterBuilder.close();
		if (changes.hidden || changes.derived) this.fieldPicker.close();
		if (changes.chart !== undefined) this.chart.resetState(this.state.chart);
		if (changes.groupBy !== undefined) this.collapsedGroups.clear();
		if (changes.summaries) this.showSummary = Object.keys(this.state.summaries).length > 0;
		this.render();
		if (card && this.doc && !this.inspector.restoreDraft(card)) this.keepDraft(card, card.value, this.doc);
	}

	private keepDraft(target: CellRef, draft: string, next: CsvDocument): void {
		const column = this.model.columns[target.column];
		const label = formatRowNumber(target.row) + (column ? ' · ' + columnLabel(column) : '');
		this.host.keepDraft(label, draft, cellValue(next, target.row, target.column));
	}

	/**
	 * `keepCursor` is for undo and redo: the same file one step back, where the
	 * cells you were on are the ones you want to look at, so they stay chosen
	 * wherever they still exist.
	 */
	setDocument(doc: CsvDocument | null, state: ViewState, keepCursor = false): void {
		const previous = this.doc;
		const reload = !!doc && !!previous && (keepCursor || previous === doc);
		const resume = (target: CellRef) => reload && !this.host.readOnly &&
			canResumeEdit(previous, doc, target.row, target.column);
		const card = this.inspector.takeDraft();
		if (this.editor && this.editing && (!resume(this.editing) || state.viewMode !== 'grid')) {
			const { row, column } = this.editing;
			if (reload && this.editor.value !== textareaText(cellValue(previous, row, column))) {
				this.keepDraft(this.editing, this.editor.value, doc);
			}
			this.cancelEdit();
		}
		this.fieldPicker.close();
		this.filterBuilder.close();
		this.sessionWidths.clear();
		const fits = (ref: CellRef | null): ref is CellRef =>
			ref !== null && doc !== null && isValidBodyRow(doc, ref.row) && ref.column < columnCount(doc) + state.derived.length;
		const active = (keepCursor || this.editor) && fits(this.active) ? this.active : null;
		// A draft can be verified independently of the rest of its old fill range.
		const rangeEnd = active && doc === previous && state === this.state && fits(this.rangeEnd) ? this.rangeEnd : null;
		const docChanged = doc !== this.doc;
		this.doc = doc;
		this.state = state;
		this.docVersion++;
		this.active = active;
		this.rangeEnd = rangeEnd;
		this.stopDrag?.();
		this.selection.clear();
		this.anchor = null;
		if (doc === null || (!keepCursor && docChanged)) {
			this.showInspector = false;
			this.inspectedRow = null;
		}
		if (doc === null) {
			this.mobileSearchOpen = false;
			this.mobileToolsOpen = false;
			this.collapsedGroups.clear();
		}
		this.gallery.resetPagination();
		this.board.resetPagination();
		this.chart.resetState(state.chart);
		this.searchComp.setValue(state.search);
		// A file that was left with summaries on comes back with them showing; one
		// that was not keeps the extra row out of the way until it is asked for.
		this.showSummary = Object.keys(state.summaries).length > 0;
		this.render();
		if (reload && card && (!resume(card) || !this.inspector.restoreDraft(card))) {
			this.keepDraft(card, card.value, doc);
		}
		if (reload && previous !== doc && this.editing) {
			this.scrollRowIntoView(this.editing.row);
			this.scrollColumnIntoView(this.editing.column);
			this.refreshWindow();
		}
	}

	/** Switches between the spreadsheet table and the gallery card grid. */
	toggleViewMode(): void {
		if (!this.isGridMode) {
			this.setMode('grid');
			return;
		}
		this.setMode('gallery');
	}

	/** Opens the Conditional Highlighting rules modal. */
	openConditionalRules(): void {
		if (this.model.columns.length === 0) {
			new Notice(t('noColumnsYet'));
			return;
		}
		openConditionalRulesModal(this.host.app, this.model.columns, this.state.conditionalRules, (nextRules) => {
			this.state.conditionalRules = nextRules;
			this.saveViewState();
			this.render();
		});
	}

	private batchSource(): BatchSource | null {
		if (!this.doc || this.host.readOnly) return null;
		return {
			path: this.host.sourcePath,
			doc: this.doc,
			version: this.docVersion,
			columns: this.model.columns,
			filteredRows: this.visibleRowOrder(),
			isFiltered: isFiltering(this.state),
		};
	}

	private batchDialog() {
		this.commitPendingEdits();
		const source = this.batchSource();
		if (!source) return null;
		const preview = new BatchPreview(source);
		return {
			preview,
			review: () => {
				const status = preview.review(this.batchSource());
				if (status === 'abort') new Notice(t('staleWrite'));
				return status;
			},
		};
	}

	/** Recheck after the modal has actually closed, including any focus/blur handlers. */
	private canApply(preview: BatchPreview): boolean {
		if (preview.isCurrent(this.batchSource())) return true;
		new Notice(t('staleWrite'));
		return false;
	}

	/** A menu or confirmation may outlive the row/column coordinates it captured. */
	private writeGuard(target: 'csv' | 'view' = 'csv'): () => boolean {
		const version = this.docVersion;
		const path = this.host.sourcePath;
		const display = this.displayItems;
		return () => {
			if (this.doc && (target === 'view' || !this.host.readOnly) && this.docVersion === version &&
				this.host.sourcePath === path && this.displayItems === display) return true;
			new Notice(t('staleWrite'));
			return false;
		};
	}

	/** Menu actions capture indices and settings. Read-only files still have view actions. */
	private guardMenu(): (action: () => void) => () => void {
		const current = this.writeGuard('view');
		return action => () => { if (current()) action(); };
	}

	/** Opens the Remove Duplicate Rows modal (single undo step). */
	async openDedupe(initialColumnIndex: number | 'all' = 'all'): Promise<void> {
		const batch = this.batchDialog();
		if (!batch) return;
		const toDelete = await promptDedupeRows(this.host.app, { ...batch, initialColumnIndex });
		if (!toDelete?.length || !this.canApply(batch.preview) || !this.doc) return;
		if (!deleteRows(this.doc, toDelete)) return;
		this.selection.clear();
		this.active = null;
		this.rangeEnd = null;
		this.inspectedRow = null;
		this.anchor = null;
		this.documentChanged();
		this.render();
		new Notice(formatDedupeNotice(toDelete.length));
	}

	/** Opens the bilingual keyboard shortcuts cheat sheet modal. */
	openShortcuts(): void {
		openShortcutsModal(this.host.app);
	}

	/** Opens or closes the right-hand row card panel. */
	toggleInspector(): void {
		if (this.isChartMode) return;
		if (this.showInspector) {
			this.closeInspector();
			return;
		}
		const target =
			this.active?.row ??
			this.selection.values().next().value ??
			this.visibleRowOrder()[0] ??
			this.model.visible[0] ??
			null;
		this.inspectRow(target);
	}

	/** Focuses the search bar (or inspector field search when inside the inspector). */
	focusSearch(): void {
		if (this.showInspector && this.inspector.containsFocus()) {
			this.inspector.focusFieldSearch();
			return;
		}
		if (Platform.isMobile) {
			this.setMobileSearch(true);
			return;
		}
		this.searchEl.focus();
		this.searchEl.select();
	}

	/** Handles an arrow key when focus is on the active leaf shell (not inside a child control). */
	focusAndStep(key: 'ArrowUp' | 'ArrowDown'): boolean {
		if (this.fieldPicker.isOpen || this.filterBuilder.isOpen || this.isChartMode) return false;
		if (this.showInspector && (this.isBoardMode || this.isGalleryMode || this.inspector.isExpanded)) {
			this.inspector.stepBy(key === 'ArrowDown' ? 1 : -1);
			return true;
		}
		if (this.isBoardMode) {
			this.board.focusCard(this.inspectedRow ?? this.active?.row ?? null);
			return true;
		}
		if (this.isGalleryMode) {
			this.gallery.focusCard(this.inspectedRow ?? this.active?.row ?? null);
			return true;
		}
		const order = this.visibleRowOrder();
		const firstCol = this.visibleColumns()[0];
		if (order.length === 0 || !firstCol) return false;
		if (this.active) {
			this.moveActiveRow(this.active.row, key === 'ArrowDown' ? 1 : -1, this.active.column);
		} else {
			const row = (this.inspectedRow !== null && order.includes(this.inspectedRow) ? this.inspectedRow : order[0]) ?? order[0];
			if (row !== undefined) {
				this.scrollRowIntoView(row);
				this.scrollColumnIntoView(firstCol.index);
				this.setActive(row, firstCol.index);
			}
		}
		return true;
	}

	/** Opens the New Row modal when the file is editable. */
	openAddRow(): void {
		if (this.host.readOnly || !this.doc) return;
		void this.openCreateRowModal();
	}

	/** Switches directly between table, gallery, board, and chart views. */
	setMode(mode: ViewMode): void {
		this.setViewMode(mode);
		this.focusActiveSurface();
	}

	currentMode(): ViewMode {
		return this.state.viewMode;
	}

	isInspectorOpen(): boolean {
		return this.showInspector;
	}

	hasActiveFilters(): boolean {
		return this.state.search.trim() !== '' || activeFilters(this.state) > 0;
	}

	hasActiveSort(): boolean {
		return this.state.sort.length > 0;
	}

	clearFilters(): void {
		if (!this.hasActiveFilters()) return;
		this.searchComp.setValue('');
		this.state.search = '';
		this.clearSessionFilters();
	}

	clearSort(): void {
		if (this.state.sort.length === 0) return;
		this.applySort([]);
	}

	/**
	 * Excel/Airtable-style Fill Down (`Cmd/Ctrl+D`):
	 * - With a multi-row selection, copies the top row's values into every row below.
	 * - With a single active cell, copies the value from the row directly above it.
	 */
	fillDown(): boolean {
		const doc = this.doc;
		const active = this.active;
		if (this.host.readOnly || !doc || !active || !this.isGridMode) return false;
		if (this.editor) this.commitEdit();

		const colsByIndex = new Map(this.model.columns.map((column) => [column.index, column]));
		const area = this.rangeEnd ? this.currentArea() : null;
		const writes: CellWrite[] = [];

		if (area && area.rows.length > 1) {
			const sourceRow = area.rows[0];
			if (sourceRow === undefined) return false;
			for (const colIndex of area.columns) {
				const column = colsByIndex.get(colIndex);
				if (!column || column.computed) continue;
				const sourceVal = cellValue(doc, sourceRow, colIndex);
				for (let i = 1; i < area.rows.length; i++) {
					const targetRow = area.rows[i];
					if (targetRow !== undefined) writes.push({ row: targetRow, column: colIndex, value: sourceVal });
				}
			}
		} else {
			const column = colsByIndex.get(active.column);
			if (!column || column.computed) return false;
			const order = this.visibleRowOrder();
			const at = order.indexOf(active.row);
			if (at <= 0) return false;
			const aboveRow = order[at - 1];
			if (aboveRow === undefined) return false;
			writes.push({ row: active.row, column: active.column, value: cellValue(doc, aboveRow, active.column) });
		}

		if (writes.length === 0) return false;
		this.writeCells(writes);
		return true;
	}

	/** Opens the Find & Replace modal over editable CSV cells (single undo step). */
	async openFindReplace(): Promise<void> {
		const batch = this.batchDialog();
		if (!batch) return;
		const result = await promptFindReplace(this.host.app, {
			...batch,
			initialColumnIndex: this.active?.column ?? null,
			initialFind: this.state.search.trim(),
		});
		if (!result || result.writes.length === 0 || !this.canApply(batch.preview)) return;

		this.writeCells(result.writes);
		new Notice(formatReplacedNotice(result.matchCount, result.cellCount));
	}

	/** Opens Obsidian's native FuzzySuggestModal to jump straight to any visible row. */
	openJumpToRow(): void {
		const order = this.inspectorRowOrder();
		if (order.length === 0) {
			new Notice(t('noRowsMatch'));
			return;
		}
		openJumpToRowModal(this.host.app, this.model, order, (rowIndex) => {
			if (this.isChartMode) {
				this.state.viewMode = 'grid';
				this.saveViewState();
				this.render();
			}
			if (this.isBoardMode) {
				this.board.scrollCardIntoView(rowIndex);
				this.inspectRow(rowIndex);
				return;
			}
			if (this.isGalleryMode) {
				this.gallery.scrollCardIntoView(rowIndex);
				this.inspectRow(rowIndex);
				return;
			}
			const visible = this.visibleColumns();
			const targetCol =
				(this.active && visible.some((col) => col.index === this.active?.column)
					? this.active.column
					: visible[0]?.index) ?? 0;
			this.scrollRowIntoView(rowIndex);
			this.scrollColumnIntoView(targetCol);
			this.setActive(rowIndex, targetCol);
			if (this.showInspector) this.inspectRow(rowIndex);
		});
	}

	/** Opens Obsidian's native FuzzySuggestModal to jump straight to any column. */
	openJumpToColumn(): void {
		if (this.model.columns.length === 0) {
			new Notice(t('noColumnsYet'));
			return;
		}
		openJumpToColumnModal(this.host.app, this.model.columns, new Set(this.state.hidden), (column) => {
			if (this.state.hidden.includes(column.key)) {
				this.state.hidden = this.state.hidden.filter((key) => key !== column.key);
				this.saveViewState();
			}
			if (!this.isGridMode) {
				this.state.viewMode = 'grid';
				this.saveViewState();
			}
			this.render();
			const order = this.visibleRowOrder();
			const targetRow =
				(this.active && order.includes(this.active.row) ? this.active.row : order[0]) ?? null;
			this.scrollColumnIntoView(column.index);
			if (targetRow !== null) {
				this.scrollRowIntoView(targetRow);
				this.setActive(targetRow, column.index);
			} else {
				this.scrollEl.focus({ preventScroll: true });
			}
		});
	}

	hasMissingFilter(): boolean {
		return hasMissingFilter(this.model.columns, this.state);
	}

	/**
	 * Builds a matrix (header + filtered/sorted body rows) for exporting or copying.
	 * When `visibleColumnsOnly` is true, hidden columns are omitted (great for Markdown).
	 * When false, all file columns are exported so the resulting CSV keeps full data.
	 */
	filteredMatrix(visibleColumnsOnly: boolean): string[][] {
		const cols = visibleColumnsOnly
			? this.visibleColumns()
			: this.model.columns.filter((column) => !column.computed);
		if (cols.length === 0) return [];
		const rows: string[][] = [cols.map((column) => column.name)];
		const order = this.inspectorRowOrder();
		for (const rowIndex of order) {
			rows.push(cols.map((column) => this.model.values.text(rowIndex, column)));
		}
		return rows;
	}

	/** Moves keyboard focus to the currently visible view (table, gallery, board, or chart). */
	private focusActiveSurface(): void {
		if (this.isBoardMode) {
			this.board.focusCard(this.inspectedRow ?? this.active?.row ?? null);
		} else if (this.isGalleryMode) {
			this.gallery.focusCard(this.inspectedRow ?? this.active?.row ?? null);
		} else if (this.isGridMode) {
			this.scrollEl.focus({ preventScroll: true });
		}
	}

	/** Flushes any in-progress edit in either the grid or the row card inspector. */
	commitPendingEdits(): void {
		this.commitEdit();
		this.inspector.commitPendingEdit();
	}

	/** Rebuilds everything: the model, the columns, the visible window. */
	render(): void {
		this.model = this.doc ? this.modelCache.build(this.doc, this.state, this.docVersion) : emptyModel();
		this.compiledRules = compileConditionalRules(this.state.conditionalRules, this.model.columns);
		this.rebuildDisplay();

		const spec = densitySpec(this.state.rowDensity);
		this.root.setCssProps({
			'--csv-deck-row-height': `${this.rowHeight}px`,
			'--csv-deck-cell-lines': String(spec.lines),
		});
		this.root.toggleClass('is-multiline', this.state.rowDensity !== 'compact');
		// The header is one row taller with the filter row in it, which on a phone
		// is a row's worth of the little space there is — styles.css gives the table
		// area that much more floor to stand on.
		this.root.toggleClass('has-filter-row', this.showFilters);
		// A button that appears the moment there is something for it to do, and is
		// absent the rest of the time, rather than a permanently greyed-out one.
		this.writeSortEl.toggleClass('is-hidden', this.state.sort.length === 0 || this.host.readOnly);

		this.renderViewBar();
		this.renderNotice();

		const isBoard = this.isBoardMode;
		const isGallery = this.isGalleryMode;
		const isChart = this.isChartMode;
		const highlighted = this.showInspector ? this.inspectedRow : this.active?.row ?? null;
		this.scrollEl.toggleClass('is-hidden', !this.isGridMode);
		if (isBoard) {
			this.gallery.render(this.model, this.state, this.collapsedGroups, null, false);
			this.chart.render(this.model, this.state, false);
			this.board.render(this.model, this.state, this.state.boardColumn, highlighted, true);
		} else if (isGallery) {
			this.board.render(this.model, this.state, this.state.boardColumn, null, false);
			this.chart.render(this.model, this.state, false);
			this.gallery.render(this.model, this.state, this.collapsedGroups, highlighted, true);
		} else if (isChart) {
			this.board.render(this.model, this.state, this.state.boardColumn, null, false);
			this.gallery.render(this.model, this.state, this.collapsedGroups, null, false);
			this.chart.render(this.model, this.state, true);
		} else {
			this.board.render(this.model, this.state, this.state.boardColumn, null, false);
			this.gallery.render(this.model, this.state, this.collapsedGroups, null, false);
			this.chart.render(this.model, this.state, false);
			this.renderColumns();
			this.renderHead();
			this.renderBody();
			this.renderFoot();
		}

		this.renderStatus();
		this.renderInspector();
		this.fieldPicker.sync(this.model.columns, this.state.hidden);
	}

	/** Re-runs the filter and sort without touching the header, which may have focus in it. */
	private renderRows(keepHiddenInspected = false): void {
		this.model = this.doc ? this.modelCache.build(this.doc, this.state, this.docVersion) : this.model;
		this.compiledRules = compileConditionalRules(this.state.conditionalRules, this.model.columns);
		this.rebuildDisplay();
		this.renderViewBar();

		const highlighted = this.showInspector ? this.inspectedRow : this.active?.row ?? null;
		if (this.isBoardMode) {
			this.board.render(this.model, this.state, this.state.boardColumn, highlighted, true);
		} else if (this.isGalleryMode) {
			this.gallery.render(this.model, this.state, this.collapsedGroups, highlighted, true);
		} else if (this.isChartMode) {
			this.chart.render(this.model, this.state, true);
		} else {
			this.renderBody();
			this.renderFoot();
		}

		this.renderStatus();
		this.renderInspector(keepHiddenInspected);
	}

	private renderViewBar(): void {
		const isBoard = this.isBoardMode;
		const isGallery = this.isGalleryMode;
		const isChart = this.isChartMode;
		this.gridModeBtn.toggleClass('is-active', this.isGridMode);
		this.galleryModeBtn.toggleClass('is-active', isGallery);
		this.boardModeBtn.toggleClass('is-active', isBoard);
		this.chartModeBtn.toggleClass('is-active', isChart);
		this.densityEl.toggleClass('is-hidden', !this.isGridMode);
		this.groupEl.toggleClass('is-hidden', isBoard || isChart);
		this.summaryBtn.toggleClass('is-hidden', !this.isGridMode);
		this.inspectorBtn.toggleClass('is-hidden', isChart);
		this.mobileAddBtn.toggleClass('is-hidden', this.host.readOnly || !this.doc);
		this.densityEl.toggleClass('is-active', this.state.rowDensity !== 'compact');
		this.rulesBtn.toggleClass('is-active', this.state.conditionalRules.length > 0);
		this.summaryBtn.toggleClass('is-active', this.showSummary);

		this.renderFieldsButton();
		this.renderFilterButton();
		this.renderActiveFiltersBar();
		this.renderGroupButton();
		this.renderSortButton();
		this.renderInspectorButton();
		this.renderSearchCount();
		this.renderMobileChrome();
	}

	private renderMobileChrome(): void {
		this.toolbarEl.toggleClass('is-mobile-search', this.mobileSearchOpen);
		this.toolbarEl.toggleClass('is-mobile-tools', this.mobileToolsOpen);

		const searching = this.state.search.trim() !== '';
		this.mobileSearchBtn.toggleClass('is-active', searching || this.mobileSearchOpen);
		this.mobileSearchBtn.setAttr('aria-expanded', this.mobileSearchOpen);
		this.mobileToolsBtn.setAttr('aria-expanded', this.mobileToolsOpen);
		const mode = this.state.viewMode;
		if (this.mobileViewBtn.dataset.mode !== mode) {
			this.mobileViewBtn.dataset.mode = mode;
			setIcon(this.mobileViewIcon, VIEW_OPTIONS[mode].icon);
			this.mobileViewBtn.setAttr('aria-label', `${t('switchView')} · ${t(VIEW_OPTIONS[mode].label)}`);
		}

		const validKeys = new Set(this.model.columns.map((column) => column.key));
		const activeModifiers =
			(this.state.hidden.some((key) => validKeys.has(key)) ? 1 : 0) +
			(this.groupColumn !== null ? 1 : 0) +
			(this.state.sort.length > 0 ? 1 : 0) +
			(this.state.rowDensity !== 'compact' ? 1 : 0) +
			(this.state.conditionalRules.length > 0 ? 1 : 0) +
			(this.showSummary ? 1 : 0);

		this.mobileToolsBtn.toggleClass('is-active', this.mobileToolsOpen || activeModifiers > 0);
		this.mobileToolsBadgeEl.toggleClass('is-hidden', activeModifiers === 0);
		if (activeModifiers > 0) this.mobileToolsBadgeEl.setText(String(activeModifiers));

		const total = this.model.total;
		const shown = this.model.visible.length;
		if (!this.doc) {
			this.mobileMetaEl.setText('');
		} else if (isFiltering(this.state)) {
			this.mobileMetaEl.setText(`${shown}/${total}`);
		} else {
			this.mobileMetaEl.setText(formatRowCount(total));
		}
		this.mobileMetaEl.toggleClass('is-filtered', isFiltering(this.state));
		this.mobileMetaEl.setAttr('aria-label', `${this.mobileMetaEl.textContent} · ${t(searching ? 'search' : 'viewTools')}`);
	}

	private setMobileSearch(open: boolean): void {
		this.mobileSearchOpen = open;
		if (open) this.mobileToolsOpen = false;
		this.renderMobileChrome();
		if (open) {
			this.searchEl.focus();
			this.searchEl.select();
		} else {
			this.searchEl.blur();
		}
	}

	private setMobileTools(open: boolean): void {
		this.mobileToolsOpen = open;
		if (open) this.mobileSearchOpen = false;
		this.renderMobileChrome();
	}

	private renderSearchCount(): void {
		const searching = this.state.search.trim() !== '';
		this.searchCountEl.toggleClass('is-hidden', !searching);
		if (!searching) return;
		const count = this.model.visible.length;
		this.searchCountEl.toggleClass('is-zero', count === 0);
		this.searchCountEl.setText(formatMatchCount(count));
	}

	private renderFieldsButton(): void {
		const validKeys = new Set(this.model.columns.map((column) => column.key));
		const hiddenCount = this.state.hidden.filter((key) => validKeys.has(key)).length;
		this.fieldsEl.toggleClass('is-active', hiddenCount > 0);
		setIcon(this.fieldsIconEl, hiddenCount > 0 ? ICONS.eyeOff : ICONS.fields);
		this.fieldsLabelEl.setText(hiddenCount > 0 ? formatHiddenCount(hiddenCount) : t('fields'));
		setTooltip(
			this.fieldsEl,
			hiddenCount > 0 ? formatHiddenCount(hiddenCount) : t('fields'),
		);
	}

	/**
	 * The toolbar's filter toggle, which is also where a filter announces itself.
	 *
	 * A filter can be hiding most of the file from behind a filter row that is
	 * collapsed, and the status bar's "3 of 142 rows" is at the other end of the
	 * view from the control that would undo it. The accent colour on the toggle
	 * is what connects the two.
	 */
	private renderFilterButton(): void {
		const count = activeFilters(this.state);
		const active = count > 0 || this.showFilters || this.filterBuilder.isOpen;
		this.filterEl.toggleClass('is-active', active);
		this.mobileFilterBtn.toggleClass('is-active', active);
		this.mobileFilterBtn.setAttr('aria-expanded', this.filterBuilder.isOpen);
		this.mobileFilterBtn.setAttr('aria-label', count ? formatFilterCount(count) : t('filterTitle'));
		this.filterLabelEl.setText(count > 0 ? formatFilterCount(count) : t('filter'));
		setTooltip(this.filterEl, count > 0 ? formatFilterCount(count) : t('filterTitle'));
	}

	private toggleFilters(): void {
		this.fieldPicker.close();
		const anchor = Platform.isMobile ? this.mobileFilterBtn : this.filterEl;
		this.filterBuilder.toggle(anchor, this.model.columns, this.state.filters, this.showFilters);
		this.renderFilterButton();
	}

	/** Slim removable chip strip shown beneath the toolbar only while column filters are active. */
	private renderActiveFiltersBar(): void {
		this.activeFiltersBarEl.empty();
		const entries = Object.entries(this.state.filters).filter(([, expr]) => expr.trim() !== '');
		if (entries.length === 0 || !this.doc) {
			this.activeFiltersBarEl.addClass('is-hidden');
			this.syncFilteredHeaders();
			return;
		}
		this.activeFiltersBarEl.removeClass('is-hidden');

		const byKey = new Map(this.model.columns.map((col) => [col.key, col]));
		for (const [colKey, expr] of entries) {
			const col = byKey.get(colKey);
			const colName = col ? columnLabel(col) : `${t('missingColumn')} · ${colKey}`;
			const chip = this.activeFiltersBarEl.createDiv({ cls: 'csv-deck-active-filter-chip' });
			chip.toggleClass('is-unresolved', !col);
			const openBtn = chip.createEl('button', {
				cls: 'csv-deck-active-filter-text',
				attr: { type: 'button' },
			});
			openBtn.createSpan({ cls: 'csv-deck-active-filter-col', text: colName });
			openBtn.createSpan({ cls: 'csv-deck-active-filter-expr', text: expr.trim() });
			setTooltip(openBtn, `${colName} · ${expr.trim()}`);

			const removeBtn = chip.createEl('button', {
				cls: 'csv-deck-active-filter-remove',
				attr: { type: 'button', 'aria-label': `${t('clear')} · ${colName}` },
			});
			openBtn.addEventListener('click', () => {
				if (col) return this.toggleFilters();
				removeBtn.focus();
				new Notice(t('missingFilter'));
			});
			setIcon(removeBtn, ICONS.close);
			removeBtn.addEventListener('click', () => this.setSessionFilter(colKey, ''));
		}

		if (entries.length > 1) {
			const clearBtn = this.activeFiltersBarEl.createEl('button', {
				cls: 'csv-deck-active-filter-clear',
				text: t('clearAllFilters'),
				attr: { type: 'button' },
			});
			clearBtn.addEventListener('click', () => this.clearSessionFilters());
		}
		this.syncFilteredHeaders();
	}

	private syncFilteredHeaders(): void {
		const activeCols = new Set(
			this.model.columns
				.filter((col) => (this.state.filters[col.key]?.trim() ?? '') !== '')
				.map((col) => String(col.index)),
		);
		for (const th of Array.from(this.headEl.querySelectorAll<HTMLElement>('th.csv-deck-header'))) {
			th.toggleClass('has-filter', th.dataset['col'] !== undefined && activeCols.has(th.dataset['col']));
		}
	}

	private renderGroupButton(): void {
		const active = this.groupColumn;
		this.groupEl.toggleClass('is-active', active !== null);
		if (!active) {
			this.groupLabelEl.setText(t('group'));
			setTooltip(this.groupEl, t('group'));
			return;
		}
		const label = columnLabel(active);
		this.groupLabelEl.setText(label.length > 14 ? `${label.slice(0, 13)}…` : label);
		setTooltip(this.groupEl, `${t('group')}: ${label}`);
	}

	private renderSortButton(): void {
		const count = this.state.sort.length;
		this.sortEl.toggleClass('is-active', count > 0);
		this.sortLabelEl.setText(count > 0 ? formatSortCount(count) : t('sort'));
		const description = this.describeSort();
		setTooltip(this.sortEl, description ? `${t('sort')}: ${description}` : t('sortByColumn'));
	}

	focus(): void {
		this.scrollEl.focus();
	}

	destroy(): void {
		if (this.frame !== null) this.scrollEl.win.cancelAnimationFrame(this.frame);
		this.frame = null;
		this.cancelStatsTimer();
		this.stopDrag?.();
		this.cancelEdit();
		this.closeSuggest();
		this.fieldPicker.close();
		this.filterBuilder.close();
		this.inspector.commitPendingEdit();
		this.inspector.destroy();
		this.gallery.destroy();
		this.board.destroy();
		this.chart.destroy();
		this.doc = null;
		this.docVersion++;
		this.root.empty();
	}

	// ---------------------------------------------------------------- chrome

	private buildChrome(): void {
		const host = this.host;
		const component = host.component;
		this.root.addClass('csv-deck');
		this.root.setCssProps({ '--csv-deck-row-height': `${this.rowHeight}px` });

		this.toolbarEl = this.root.createDiv({ cls: 'csv-deck-toolbar' });
		const primary = this.toolbarEl.createDiv({ cls: 'csv-deck-toolbar-primary' });

		this.mobileViewBtn = primary.createEl('button', {
			cls: 'clickable-icon csv-deck-mobile-view',
			attr: { type: 'button', 'aria-haspopup': 'menu' },
		});
		this.mobileViewIcon = this.mobileViewBtn.createSpan();
		setIcon(this.mobileViewBtn.createSpan(), ICONS.chevronDown);
		component.registerDomEvent(this.mobileViewBtn, 'click', event => this.viewMenu(event));
		const viewSwitch = primary.createDiv({ cls: 'csv-deck-view-switch' });
		this.gridModeBtn = this.iconButton(viewSwitch, ICONS.table, t('tableView'), () => {
			this.setMode('grid');
		});
		this.galleryModeBtn = this.iconButton(viewSwitch, ICONS.gallery, t('galleryView'), () => {
			this.setMode('gallery');
		});
		this.boardModeBtn = this.iconButton(viewSwitch, ICONS.board, t('boardView'), () => {
			this.setMode('board');
		});
		this.chartModeBtn = this.iconButton(viewSwitch, ICONS.chart, t('chartView'), () => {
			this.setMode('chart');
		});

		this.mobileMetaEl = primary.createEl('button', {
			cls: 'csv-deck-mobile-meta',
			attr: { type: 'button', 'aria-label': t('viewTools') },
		});
		component.registerDomEvent(this.mobileMetaEl, 'click', () => {
			if (this.state.search.trim() !== '') this.setMobileSearch(true);
			else this.setMobileTools(!this.mobileToolsOpen);
		});

		const searchWrap = primary.createDiv({ cls: 'csv-deck-search-wrap' });
		const searchClose = searchWrap.createEl('button', {
			cls: 'clickable-icon csv-deck-search-close',
			attr: { type: 'button', 'aria-label': t('closeSearch') },
		});
		setIcon(searchClose, ICONS.arrowLeft);
		component.registerDomEvent(searchClose, 'click', () => {
			this.setMobileSearch(false);
		});

		this.searchComp = new SearchComponent(searchWrap);
		this.searchComp.inputEl.parentElement?.addClass('csv-deck-search-native');
		this.searchComp.setPlaceholder(t('searchPlaceholder'));
		this.searchComp.onChange((value) => {
			if (this.state.search === value) return;
			this.state.search = value;
			this.gallery.resetPagination();
			// Not persisted — see state.ts. A search is a question, not a setting.
			this.renderRows();
		});
		this.searchEl = this.searchComp.inputEl;
		this.searchEl.addClass('csv-deck-search');
		this.searchEl.setAttrs({ enterkeyhint: 'search', 'aria-label': t('searchPlaceholder') });
		this.searchCountEl = searchWrap.createSpan({ cls: 'csv-deck-search-count is-hidden' });
		component.registerDomEvent(this.searchEl, 'keydown', (event: KeyboardEvent) => {
			if (event.isComposing || event.key === 'Process') return;
			if (Platform.isMobile) {
				if (event.key === 'Escape' || event.key === 'Enter') {
					event.preventDefault();
					this.setMobileSearch(false);
				}
				return;
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				if (this.searchEl.value !== '') {
					this.searchComp.setValue('');
					this.state.search = '';
					this.gallery.resetPagination();
					this.renderRows();
					return;
				}
				this.focusActiveSurface();
				return;
			}
			if (event.key === 'Enter' || event.key === 'ArrowDown') {
				event.preventDefault();
				this.jumpToFirstVisibleRow();
			}
		});

		const mobileTriggers = primary.createDiv({ cls: 'csv-deck-mobile-triggers' });
		this.mobileSearchBtn = this.iconButton(mobileTriggers, ICONS.search, t('search'), () => {
			this.setMobileSearch(true);
		});
		this.mobileFilterBtn = this.iconButton(mobileTriggers, ICONS.filter, t('filterTitle'), () => this.toggleFilters());

		const toolsBtn = mobileTriggers.createEl('button', {
			cls: 'clickable-icon csv-deck-action csv-deck-mobile-tools-btn',
			attr: { type: 'button', 'aria-label': t('viewTools') },
		});
		setIcon(toolsBtn.createSpan({ cls: 'csv-deck-mobile-tools-icon' }), ICONS.sliders);
		this.mobileToolsBadgeEl = toolsBtn.createSpan({ cls: 'csv-deck-mobile-badge is-hidden' });
		setTooltip(toolsBtn, t('viewTools'));
		component.registerDomEvent(toolsBtn, 'click', () => {
			this.setMobileTools(!this.mobileToolsOpen);
		});
		this.mobileToolsBtn = toolsBtn;

		this.mobileAddBtn = this.iconButton(mobileTriggers, ICONS.plus, t('addRow'), () => this.openAddRow());
		this.mobileAddBtn.addClass('csv-deck-add-row-btn');

		const strip = this.toolbarEl.createDiv({ cls: 'csv-deck-toolbar-strip' });

		const fields = this.pillButton(strip, ICONS.fields, t('fields'), () => {
			this.filterBuilder.close();
			this.fieldPicker.toggle(this.fieldsEl, this.model.columns, this.state.hidden);
		});
		this.fieldsEl = fields.button;
		this.fieldsIconEl = fields.icon;
		this.fieldsLabelEl = fields.label;

		const filter = this.pillButton(strip, ICONS.filter, t('filter'), () => this.toggleFilters());
		filter.button.addClass('csv-deck-strip-filter');
		this.filterEl = filter.button;
		this.filterLabelEl = filter.label;

		const group = this.pillButton(strip, ICONS.group, t('group'), (event) => {
			this.groupMenu(event);
		});
		this.groupEl = group.button;
		this.groupLabelEl = group.label;

		const sort = this.pillButton(strip, ICONS.sort, t('sort'), (event) => {
			this.sortMenu(event);
		});
		this.sortEl = sort.button;
		this.sortLabelEl = sort.label;

		this.densityEl = this.iconButton(strip, ICONS.density, t('rowHeight'), (event) => {
			this.densityMenu(event);
		});
		this.densityEl.addClass('csv-deck-secondary');

		strip.createDiv({ cls: 'csv-deck-toolbar-sep' });

		const addRowBtn = this.iconButton(strip, ICONS.plus, t('addRow'), () => {
			void this.openCreateRowModal();
		});
		addRowBtn.addClass('csv-deck-add-row-btn');
		this.iconButton(strip, ICONS.addCol, t('addColumn'), () => {
			void this.addColumnAtEnd();
		}).addClass('csv-deck-secondary');
		this.iconButton(strip, ICONS.formula, t('addDerived'), () => {
			void this.addDerivedColumn();
		}).addClass('csv-deck-secondary');
		this.rulesBtn = this.iconButton(strip, ICONS.palette, t('conditionalRules'), () => {
			this.openConditionalRules();
		});
		this.rulesBtn.addClass('csv-deck-secondary');
		this.summaryBtn = this.iconButton(strip, ICONS.sigma, t('summaryToggle'), () => {
			this.showSummary = !this.showSummary;
			this.render();
		});
		this.summaryBtn.addClass('csv-deck-secondary');
		this.inspectorBtn = this.iconButton(strip, ICONS.panel, t('showInspector'), () => {
			this.toggleInspector();
		});
		this.inspectorBtn.addClass('csv-deck-strip-inspector');
		const more = this.iconButton(strip, ICONS.more, t('moreOptions'), event => this.moreMenu(event));
		more.addClass('csv-deck-mobile-more');
		more.setAttr('aria-haspopup', 'menu');

		// Labelled rather than an icon, and last in the toolbar. It is the one
		// control here that changes the file rather than the view, it is only
		// present when a sort is on, and appearing at the end means none of the
		// buttons beside it move when it does.
		this.writeSortEl = strip.createEl('button', { cls: 'csv-deck-write-sort is-hidden', attr: { type: 'button' } });
		setIcon(this.writeSortEl.createSpan({ cls: 'csv-deck-write-sort-icon' }), ICONS.writeSort);
		this.writeSortEl.createSpan({ text: t('writeOrder') });
		setTooltip(this.writeSortEl, t('writeOrderTip'));
		component.registerDomEvent(this.writeSortEl, 'click', () => void this.writeSortToFile());

		this.activeFiltersBarEl = this.root.createDiv({ cls: 'csv-deck-active-filters is-hidden' });
		this.noticeEl = this.root.createDiv({ cls: 'csv-deck-notice' });

		this.workspaceEl = this.root.createDiv({ cls: 'csv-deck-workspace' });
		this.scrollEl = this.workspaceEl.createDiv({ cls: 'csv-deck-scroll', attr: { tabindex: '0' } });
		this.tableEl = this.scrollEl.createEl('table', { cls: 'csv-deck-table' });
		this.colgroupEl = this.tableEl.createEl('colgroup');
		this.headEl = this.tableEl.createEl('thead');
		this.bodyEl = this.tableEl.createEl('tbody');
		// After the body in the DOM, and stuck to the bottom of the scroll container
		// rather than to the end of the rows — a total you have to scroll to is a
		// total you have to go looking for.
		this.footEl = this.tableEl.createEl('tfoot');
		// A sibling of the table rather than a row inside it. The table is only as
		// wide as its columns add up to — 56px for a file with no columns at all —
		// and a message in a cell of that table is a message clipped to that width.
		this.emptyEl = this.scrollEl.createDiv({ cls: 'csv-deck-empty' });

		const onEmpty = (parent: HTMLElement) => this.renderEmptyContent(parent.createDiv({ cls: 'csv-deck-gallery-empty' }));
		this.gallery = new GalleryView(this.workspaceEl, {
			app: host.app,
			component,
			get sourcePath() {
				return host.sourcePath;
			},
			onSelectCard: (rowIndex) => this.inspectRow(rowIndex),
			onRowContextMenu: (event, rowIndex) => this.rowMenu(event, rowIndex),
			onToggleGroup: (groupKey) => this.toggleGroup(groupKey),
			onEmpty,
		});

		this.board = new BoardView(this.workspaceEl, {
			component,
			get readOnly() {
				return host.readOnly;
			},
			onSelectCard: (rowIndex) => this.inspectRow(rowIndex),
			onRowContextMenu: (event, rowIndex) => this.rowMenu(event, rowIndex),
			onMoveCard: (rowIndex, columnIndex, newValue) => this.writeCellFromBoard(rowIndex, columnIndex, newValue),
			onAddCardInLane: (columnIndex, laneValue) => void this.openCreateRowModal({ [columnIndex]: laneValue }),
			onChangeBoardColumn: (columnKey) => {
				this.state.boardColumn = columnKey;
				this.saveViewState();
				this.render();
			},
			onEmpty,
		});

		this.chart = new ChartView(this.workspaceEl, {
			component,
			onFilterByBucket: (columnKey, value, isEmpty) => this.filterFromChart(columnKey, value, isEmpty),
			onChartConfigChange: (config) => {
				this.state.chart = config;
				this.saveViewState();
			},
			onEmpty,
		});

		this.fieldPicker = new FieldPicker(this.root, {
			component,
			onToggleColumn: (key) => this.toggleHiddenColumn(key),
			onShowAll: () => this.showAllColumns(),
			onHideAll: () => this.hideAllColumns(),
		});

		this.filterBuilder = new FilterBuilder(this.root, {
			component,
			onApplyFilter: (columnKey, expression) => this.setSessionFilter(columnKey, expression),
			onClearAll: () => this.clearSessionFilters(),
			onToggleHeaderRow: () => {
				if (!this.isGridMode) {
					this.state.viewMode = 'grid';
					this.saveViewState();
				}
				this.showFilters = !this.showFilters;
				this.filterBuilder.syncHeaderToggle(this.showFilters);
				this.render();
			},
			onExportFiltered: host.onExportFiltered ? () => host.onExportFiltered?.() : undefined,
			onClose: () => this.renderFilterButton(),
		});

		this.inspector = new RowInspector(this.workspaceEl, {
			app: host.app,
			component: host.component,
			hoverParent: host.hoverParent,
			hoverSource: host.hoverSource,
			writeGuard: () => this.writeGuard(),
			get readOnly() {
				return host.readOnly;
			},
			get sourcePath() {
				return host.sourcePath;
			},
			getColumnOptions: (columnKey) => this.optionsForColumnKey(columnKey),
			getMultiSelectOptions: (columnKey) => this.multiSelectOptionsForColumnKey(columnKey),
			onPinOptionColor: (columnKey, option, tone) => this.pinOptionColor(columnKey, option, tone),
			onCreateNote: (row) => this.openCreateNoteFromRow(row),
			onSelectRow: (row) => this.focusInspectedRow(row),
			onEditCell: (row, column, value) => this.writeCellFromInspector(row, column, value),
			onClose: () => {
				this.closeInspector();
				if (this.isGridMode) this.scrollEl.focus();
			},
			onLayoutChange: () => this.refreshWindow(),
		});

		this.statusEl = this.root.createDiv({ cls: 'csv-deck-status' });

		component.registerDomEvent(this.scrollEl, 'scroll', () => {
			this.scheduleWindow();
		});
		component.registerDomEvent(this.scrollEl, 'keydown', (event: KeyboardEvent) => this.onKeyDown(event));
		component.registerDomEvent(this.root, 'keydown', (event: KeyboardEvent) => this.onWorkspaceKeyDown(event));
		component.registerDomEvent(this.scrollEl, 'copy', (event: ClipboardEvent) => this.onCopy(event, false));
		component.registerDomEvent(this.scrollEl, 'cut', (event: ClipboardEvent) => this.onCopy(event, true));
		component.registerDomEvent(this.scrollEl, 'paste', (event: ClipboardEvent) => this.onPaste(event));

		this.delegateHead();
		this.delegateBody();
		this.delegateFoot();
	}

	private iconButton(
		parent: HTMLElement,
		icon: string,
		label: string,
		onClick: (event: MouseEvent) => void,
	): HTMLElement {
		const button = parent.createEl('button', {
			cls: 'clickable-icon csv-deck-action',
			attr: { type: 'button', 'aria-label': label },
		});
		setIcon(button, icon);
		setTooltip(button, label);
		this.host.component.registerDomEvent(button, 'click', onClick);
		return button;
	}

	private pillButton(
		parent: HTMLElement,
		icon: string,
		text: string,
		onClick: (event: MouseEvent) => void,
	): { button: HTMLElement; icon: HTMLElement; label: HTMLElement } {
		const button = parent.createEl('button', {
			cls: 'csv-deck-pill-btn',
			attr: { type: 'button' },
		});
		const iconEl = button.createSpan({ cls: 'csv-deck-pill-btn-icon' });
		setIcon(iconEl, icon);
		const label = button.createSpan({ cls: 'csv-deck-pill-btn-label', text });
		this.host.component.registerDomEvent(button, 'click', onClick);
		return { button, icon: iconEl, label };
	}

	private renderNotice(): void {
		this.noticeEl.empty();
		this.noticeEl.toggleClass('is-visible', false);
		const doc = this.doc;
		if (!doc) return;

		const messages: string[] = [];
		if (this.host.readOnly) {
			messages.push(t('readOnlyNotice'));
		}
		for (const warning of doc.warnings.slice(0, 3)) {
			messages.push(`${formatWarningWhere(warning.row, warning.field)}: ${t(WARNING_TEXT[warning.kind])}`);
		}
		if (messages.length === 0) return;

		this.noticeEl.toggleClass('is-visible', true);
		for (const message of messages) this.noticeEl.createDiv({ text: message });
	}

	// --------------------------------------------------------------- columns

	private visibleColumns(): Column[] {
		return visibleColumnsOf(this.model.columns, this.state.hidden);
	}

	private widthOf(column: Column): number {
		return this.sessionWidths.get(column.key) ?? this.state.widths[column.key] ?? this.host.settings.defaultColumnWidth;
	}

	/** The distance from the left edge at which a pinned column comes to rest, or null when it scrolls. */
	private pinnedOffset(visibleIndex: number): number | null {
		if (visibleIndex >= this.state.pinned) return null;
		const visible = this.visibleColumns();
		let offset = this.host.settings.showRowNumbers ? ROW_NUMBER_WIDTH : 0;
		for (let i = 0; i < visibleIndex; i++) {
			const column = visible[i];
			if (column) offset += this.widthOf(column);
		}
		return offset;
	}

	private pin(cell: HTMLElement, visibleIndex: number): void {
		const offset = this.pinnedOffset(visibleIndex);
		if (offset === null) return;
		cell.addClass('is-pinned');
		cell.style.setProperty('left', `${offset}px`);
	}

	private renderColumns(): void {
		this.colgroupEl.empty();
		let total = 0;

		if (this.host.settings.showRowNumbers) {
			const col = this.colgroupEl.createEl('col');
			col.style.setProperty('width', `${ROW_NUMBER_WIDTH}px`);
			total += ROW_NUMBER_WIDTH;
		}
		for (const column of this.visibleColumns()) {
			const width = this.widthOf(column);
			const col = this.colgroupEl.createEl('col');
			col.style.setProperty('width', `${width}px`);
			total += width;
		}

		// `table-layout: fixed` with an auto width takes the *container's* width
		// and squeezes the columns into it — so a table wider than the pane never
		// overflows, and never scrolls sideways. Stating the width is what makes
		// the columns the widths they claim to be, and therefore also what makes
		// the pinned-column offsets computed from those widths correct.
		this.tableEl.style.setProperty('width', `${total}px`);
	}

	// ------------------------------------------------------------------ head

	private renderHead(): void {
		this.headEl.empty();
		const columns = this.visibleColumns();
		if (columns.length === 0) return;

		const row = this.headEl.createEl('tr', { cls: 'csv-deck-head-row' });

		if (this.host.settings.showRowNumbers) {
			// The row-number column is always pinned and always at zero, so its
			// offset is a class rather than a computed inline style.
			const corner = row.createEl('th', { cls: 'csv-deck-corner is-pinned is-pinned-start' });
			setTooltip(corner, t('rowNumbersTip'));
		}

		const canDragCol = !Platform.isMobile && !this.host.readOnly;
		const sort = this.state.sort;
		columns.forEach((column, visibleIndex) => {
			const cell = row.createEl('th', { cls: 'csv-deck-header' });
			cell.dataset['col'] = String(column.index);
			if (this.state.filters[column.key]?.trim()) cell.addClass('has-filter');
			if (canDragCol && !column.computed) cell.setAttr('draggable', 'true');
			this.pin(cell, visibleIndex);

			const label = cell.createDiv({ cls: 'csv-deck-header-label' });
			if (column.computed) {
				// A mark on the header rather than on every cell: the column is computed,
				// which is a fact about the column, and the cells have enough in them.
				const mark = label.createSpan({ cls: 'csv-deck-computed-mark' });
				setIcon(mark, column.computed.error ? ICONS.alert : ICONS.formula);
				if (column.computed.error) mark.addClass('is-broken');
			}
			const name = label.createSpan({ cls: 'csv-deck-header-name', text: columnLabel(column) });
			if (!column.name) name.addClass('is-unnamed');

			const rank = sortRank(sort, column.index);
			if (rank) {
				const arrow = label.createSpan({ cls: 'csv-deck-sort' });
				setIcon(arrow, rank.descending ? ICONS.arrowDown : ICONS.arrowUp);
				// The number is what makes a two-column sort readable at a glance, and
				// with one column there is no order to state.
				if (sort.length > 1) arrow.createSpan({ cls: 'csv-deck-sort-rank', text: String(rank.position + 1) });
			}

			// Everything the column menu holds — pinning, the type override, insert,
			// rename, delete — hangs off a right-click, and a phone has no such thing.
			// Long-press produces a `contextmenu` event on some platforms and a text
			// selection on others, which is not a basis for the only route to half the
			// features, so on mobile the header carries a button that says so.
			if (Platform.isMobile) {
				const more = label.createSpan({ cls: 'csv-deck-header-more' });
				setIcon(more, ICONS.chevronDown);
			}

			setTooltip(cell, this.headerTooltip(column));
			cell.createDiv({ cls: 'csv-deck-resize' });
		});

		if (this.showFilters) this.renderFilterRow();
	}

	private headerTooltip(column: Column): string {
		const name = column.name || t('unnamedColumn');
		const typeText = columnTypeLabel(column.type);
		const computed = column.computed;
		if (!computed) return `${name} · ${typeText}${column.overridden ? ` (${t('typeSetByYou')})` : ''}`;
		// The formula first: it is the answer to "where does this number come from",
		// which is the only question this column ever raises.
		return computed.error
			? `${name} · ${computed.source}\n${computed.error}`
			: `${name} · ${computed.source}\n${t('computedNeverWritten')} · ${typeText}`;
	}

	private renderFilterRow(): void {
		const row = this.headEl.createEl('tr', { cls: 'csv-deck-filter-row' });
		if (this.host.settings.showRowNumbers) {
			row.createEl('th', { cls: 'is-pinned is-pinned-start' });
		}

		this.visibleColumns().forEach((column, visibleIndex) => {
			const cell = row.createEl('th');
			this.pin(cell, visibleIndex);
			const input = cell.createEl('input', {
				cls: 'csv-deck-filter',
				attr: { type: 'text', placeholder: t('filterInputPlaceholder') },
			});
			input.dataset['col'] = String(column.index);
			input.value = this.state.filters[column.key] ?? '';
			this.markFilter(input);
		});
	}

	/**
	 * What the box is doing, said on the box itself.
	 *
	 * The help is on every filter box because a filter box is where somebody
	 * wonders whether `> 80` would work, and there is nowhere else to put it — the
	 * row is a row of unlabelled inputs by design. An expression that cannot be
	 * read filters nothing rather than emptying the table, so the box has to say
	 * that too, or the answer to a typo is a table that ignores you.
	 */
	private markFilter(input: HTMLInputElement): void {
		const problem = compileFilter(input.value).problem;
		input.toggleClass('is-invalid', problem !== null);
		setTooltip(input, problem ? `${problem}\n${t('filterNotApplied')}` : t('filterHelp'));
	}

	private delegateHead(): void {
		const component = this.host.component;

		component.registerDomEvent(this.headEl, 'click', (event: MouseEvent) => {
			const target = asElement(event.target);
			if (!target || target.closest('.csv-deck-resize') || target.closest('.csv-deck-filter')) return;
			const column = this.columnFrom(target);
			if (!column) return;
			if (target.closest('.csv-deck-header-more')) {
				this.columnMenu(event, column);
				return;
			}
			// Shift adds the column to the sort instead of replacing it, which is what
			// every table that has ever had a second sort column uses.
			this.applySort(nextSort(this.state.sort, column.index, event.shiftKey));
		});

		component.registerDomEvent(this.headEl, 'contextmenu', (event: MouseEvent) => {
			const column = this.columnFrom(asElement(event.target));
			if (!column) return;
			event.preventDefault();
			this.columnMenu(event, column);
		});

		component.registerDomEvent(this.headEl, 'input', (event: Event) => {
			const target = asElement(event.target);
			if (!target || !target.classList.contains('csv-deck-filter')) return;
			const column = this.columnFrom(target);
			if (!column || !target.instanceOf(HTMLInputElement)) return;
			if (target.value === '') delete this.state.filters[column.key];
			else this.state.filters[column.key] = target.value;
			this.markFilter(target);
			this.saveViewState();
			// Rows only: re-rendering the head would take focus out of the box
			// currently being typed into.
			this.renderRows();
		});

		component.registerDomEvent(this.headEl, 'keydown', (event: KeyboardEvent) => {
			if (event.isComposing || event.key === 'Process') return;
			const target = asElement(event.target);
			if (!target || !target.classList.contains('csv-deck-filter') || !target.instanceOf(HTMLInputElement)) return;
			if (event.key === 'Escape') {
				event.preventDefault();
				if (target.value !== '') {
					target.value = '';
					const column = this.columnFrom(target);
					if (column) {
						delete this.state.filters[column.key];
						this.markFilter(target);
						this.saveViewState();
						this.renderRows();
					}
					return;
				}
				this.scrollEl.focus({ preventScroll: true });
				return;
			}
			if (event.key === 'Enter' || event.key === 'ArrowDown') {
				event.preventDefault();
				const column = this.columnFrom(target);
				this.jumpToFirstVisibleRow(column?.index);
			}
		});

		component.registerDomEvent(this.headEl, 'pointerdown', (event: PointerEvent) => {
			const target = asElement(event.target);
			if (!target || !target.classList.contains('csv-deck-resize')) return;
			const column = this.columnFrom(target);
			if (!column) return;
			this.startResize(event, target, column);
		});

		component.registerDomEvent(this.headEl, 'dblclick', (event: MouseEvent) => {
			const target = asElement(event.target);
			if (!target || !target.classList.contains('csv-deck-resize')) return;
			const column = this.columnFrom(target);
			if (!column) return;
			this.autoFitColumn(column);
		});

		// Drag column headers to reorder file columns directly in the CSV.
		let draggedCol: number | null = null;
		let dropSide: 'left' | 'right' = 'left';
		const clearColDrag = () => {
			draggedCol = null;
			for (const el of Array.from(
				this.headEl.querySelectorAll('.is-col-dragging, .is-drop-left, .is-drop-right'),
			)) {
				el.removeClass('is-col-dragging', 'is-drop-left', 'is-drop-right');
			}
		};

		component.registerDomEvent(this.headEl, 'dragstart', (event: DragEvent) => {
			if (Platform.isMobile || this.host.readOnly) {
				event.preventDefault();
				return;
			}
			const target = asElement(event.target);
			if (!target || target.closest('.csv-deck-resize') || target.closest('.csv-deck-filter')) {
				event.preventDefault();
				return;
			}
			const th = target.closest<HTMLElement>('th.csv-deck-header');
			const column = th ? this.columnFrom(th) : null;
			if (!th || !column || column.computed) {
				event.preventDefault();
				return;
			}
			draggedCol = column.index;
			th.addClass('is-col-dragging');
			event.dataTransfer?.setData('application/x-csv-deck-col', String(column.index));
			if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
		});

		component.registerDomEvent(this.headEl, 'dragover', (event: DragEvent) => {
			if (draggedCol === null) return;
			const th = asElement(event.target)?.closest<HTMLElement>('th.csv-deck-header') ?? null;
			const column = th ? this.columnFrom(th) : null;
			if (!th || !column || column.computed || column.index === draggedCol) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
			const rect = th.getBoundingClientRect();
			dropSide = event.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
			for (const other of Array.from(this.headEl.querySelectorAll('.is-drop-left, .is-drop-right'))) {
				if (other !== th) other.removeClass('is-drop-left', 'is-drop-right');
			}
			th.toggleClass('is-drop-left', dropSide === 'left');
			th.toggleClass('is-drop-right', dropSide === 'right');
		});

		component.registerDomEvent(this.headEl, 'dragleave', (event: DragEvent) => {
			if (draggedCol === null) return;
			const th = asElement(event.target)?.closest<HTMLElement>('th.csv-deck-header') ?? null;
			const related = asElement(event.relatedTarget);
			if (th && (!related || !th.contains(related))) {
				th.removeClass('is-drop-left', 'is-drop-right');
			}
		});

		component.registerDomEvent(this.headEl, 'drop', (event: DragEvent) => {
			const from = draggedCol;
			const side = dropSide;
			clearColDrag();
			if (from === null || this.host.readOnly) return;
			const th = asElement(event.target)?.closest<HTMLElement>('th.csv-deck-header') ?? null;
			const column = th ? this.columnFrom(th) : null;
			if (!column || column.computed || column.index === from) return;
			event.preventDefault();
			let targetIndex = side === 'left' ? column.index : column.index + 1;
			if (from < targetIndex) targetIndex -= 1;
			targetIndex = clamp(targetIndex, 0, Math.max(0, this.fileColumns() - 1));
			if (targetIndex !== from) this.moveColumnTo(from, targetIndex);
		});

		component.registerDomEvent(this.headEl, 'dragend', clearColDrag);
	}

	/** Computes a comfortable width from visible values, kept in memory only. */
	private autoFitColumn(column: Column): void {
		const fitted = autoFitColumnWidth(
			columnLabel(column),
			this.columnValues(column),
			this.state.pills.includes(column.key),
			MIN_COLUMN_WIDTH,
			MAX_COLUMN_WIDTH,
		);
		if (this.sessionWidths.get(column.key) === fitted) {
			this.sessionWidths.delete(column.key);
		} else {
			this.sessionWidths.set(column.key, fitted);
		}
		this.render();
	}

	/**
	 * Dragging a column edge, by mouse or by finger.
	 *
	 * The finger is why there is a slop threshold. On a phone the handle has to be
	 * wide enough to hit and therefore sits *inside* the right-hand end of the
	 * header, over territory that was a plain header tap before — so a press that
	 * never travels `RESIZE_SLOP` is handed back as one. Nothing is written to the
	 * width until it does, which also means a stray touch leaves no trace.
	 */
	private startResize(event: PointerEvent, handle: HTMLElement, column: Column): void {
		event.preventDefault();
		event.stopPropagation();

		const startX = event.clientX;
		const startWidth = this.widthOf(column);
		let dragging = false;
		handle.setPointerCapture(event.pointerId);

		const move = (moved: PointerEvent) => {
			const delta = moved.clientX - startX;
			if (!dragging && Math.abs(delta) < RESIZE_SLOP) return;
			dragging = true;
			this.sessionWidths.delete(column.key);
			this.state.widths[column.key] = Math.round(clamp(startWidth + delta, MIN_COLUMN_WIDTH, MAX_COLUMN_WIDTH));
			// Only the column widths, and deliberately not a full render: rebuilding
			// the head would replace the handle that currently holds pointer capture,
			// and the drag would stop dead. Pinned columns to the right of this one
			// therefore sit at a stale offset until the pointer comes up.
			this.renderColumns();
			// Narrowing a column brings others into view, which a wide table has
			// not drawn yet.
			this.refreshWindow();
		};
		const up = () => {
			handle.removeEventListener('pointermove', move);
			handle.removeEventListener('pointerup', up);
			handle.removeEventListener('pointercancel', up);
			if (!dragging) {
				// Only where the handle covers part of the header. On a desktop it is a
				// sliver straddling the border, and a click on a border sorting the
				// column would be a surprise.
				if (Platform.isMobile) this.applySort(nextSort(this.state.sort, column.index));
				return;
			}
			this.saveViewState();
			this.render();
		};

		handle.addEventListener('pointermove', move);
		handle.addEventListener('pointerup', up);
		handle.addEventListener('pointercancel', up);
	}

	private columnFrom(target: HTMLElement | null): Column | null {
		const holder = target?.closest<HTMLElement>('[data-col]');
		if (!holder) return null;
		const index = Number(holder.dataset['col']);
		return this.model.columns.find((column) => column.index === index) ?? null;
	}

	// ------------------------------------------------------------------ body

	/**
	 * The window of rows that fills the viewport, recomputed after a scroll or a
	 * resize. Without the resize half, making a pane taller leaves blank space
	 * under the last rendered row until something scrolls.
	 *
	 * On a phone the keyboard opening is a resize, and it arrives *after* the tap
	 * that started the edit: the table area is suddenly a few rows tall and the
	 * row being typed into can be below the bottom of it. So while a cell is being
	 * edited the resize moves that row back into view before updating the window.
	 */
	onResize(): void {
		this.inspector.onResize();
		const editing = this.editing;
		if (editing) {
			this.scrollRowIntoView(editing.row);
			this.scrollColumnIntoView(editing.column);
		}
		this.refreshWindow();
	}

	private refreshWindow(): void {
		this.renderBody(false);
	}

	/** At most one window move per frame, however many scroll events arrive in it. */
	private scheduleWindow(): void {
		if (this.frame !== null) return;
		// The window the table is in: a popout's frames keep coming while the main
		// window is minimised, and the main window's do not.
		this.frame = this.scrollEl.win.requestAnimationFrame(() => {
			this.frame = null;
			this.refreshWindow();
		});
	}

	private rebuildDisplay(): void {
		this.rowOrder = null;
		this.rowPositions = null;
		const grouped = buildGroups(this.model, this.state.groupBy);
		if (grouped) {
			this.groupColumn = grouped.column;
			this.displayItems = buildGroupedDisplay(grouped.groups, this.collapsedGroups);
		} else {
			this.groupColumn = null;
			this.displayItems = this.model.visible.map((rowIndex) => ({ kind: 'row', rowIndex }));
		}
		if (this.selection.size || this.anchor !== null) {
			const shown = new Set(this.visibleRowOrder());
			for (const row of this.selection) if (!shown.has(row)) this.selection.delete(row);
			if (this.anchor !== null && !shown.has(this.anchor)) this.anchor = null;
		}
		if (this.editor && this.editing && this.doc) {
			const { row, column } = this.editing;
			if (!this.isGridMode || this.displayPositionOf(row) < 0 || this.state.hidden.includes(this.model.columns[column]?.key ?? '')) {
				if (this.editor.value !== textareaText(cellValue(this.doc, row, column))) {
					this.keepDraft(this.editing, this.editor.value, this.doc);
				}
				this.cancelEdit();
			}
		}
	}

	private visibleRowOrder(): readonly number[] {
		if (this.rowOrder) return this.rowOrder;
		const rows: number[] = [];
		for (const item of this.displayItems) {
			if (item.kind === 'row') rows.push(item.rowIndex);
		}
		this.rowOrder = rows;
		return rows;
	}

	private displayPositionOf(rowIndex: number): number {
		let positions = this.rowPositions;
		if (!positions) {
			positions = new Map();
			this.displayItems.forEach((item, position) => {
				if (item.kind === 'row') positions?.set(item.rowIndex, position);
			});
			this.rowPositions = positions;
		}
		return positions.get(rowIndex) ?? -1;
	}

	/**
	 * The rows in the window, between two spacers that stand in for the rest.
	 *
	 * `force` is false only for a scroll or a resize, which change which rows are
	 * on screen and nothing about any of them. Then a window that has not moved
	 * is left alone, and one that has keeps the rows it still contains, so only
	 * the rows coming into view are built. Every other caller has changed what a
	 * row shows, and gets all of them built again.
	 */
	private renderBody(force = true): void {
		if (!this.isGridMode) {
			this.bodyFresh = false;
			return;
		}
		// Measured *before* the body is replaced, and this order is the whole
		// difference between a grid that scrolls and one that does not.
		//
		// Emptying the tbody collapses the table to its header. Reading a layout
		// property while it is in that state — which `clientHeight` and
		// `offsetHeight` both do — makes the browser flush layout, see a scroll
		// container whose content no longer overflows, and clamp `scrollTop` to
		// zero. Since this runs on scroll, the wheel would move the view down and
		// this would snap it straight back to the top.
		const height = this.rowHeight;
		const scrollTop = this.scrollEl.scrollTop;
		const viewport = viewportHeight(this.scrollEl.clientHeight, this.scrollEl.win.innerHeight);
		const headHeight = this.headEl.offsetHeight;
		const visibleCols = this.visibleColumns();
		// The columns drawn are kept for as long as they cover the ones in view,
		// so a sideways scroll builds the window again once every few columns
		// rather than at each one.
		const inView = this.columnsInView(
			visibleCols,
			this.scrollEl.scrollLeft,
			// Zero while the pane is not laid out, and then the window's is the most it could be.
			this.scrollEl.clientWidth || this.scrollEl.win.innerWidth,
		);
		const drawn = this.columnSpanDrawn;
		const sameColumns = !force && this.bodyFresh && drawn.first <= inView.first && drawn.last >= inView.last;
		const span = sameColumns ? drawn : this.columnWindow(visibleCols, inView);
		const total = this.displayItems.length;
		const { first, last } = rowWindow(scrollTop, viewport, headHeight, height, total, OVERSCAN);
		if (!force && this.bodyFresh && sameColumns && first === this.windowStart && last === this.windowEnd) {
			this.placeEditor();
			return;
		}
		this.columnSpanDrawn = span;

		if (total === 0 || visibleCols.length === 0) {
			this.bodyEl.empty();
			this.rowEls.clear();
			this.windowStart = 0;
			this.windowEnd = 0;
			this.bodyFresh = true;
			this.renderEmptyState();
			return;
		}

		this.showEmptyState(false);

		// Rows drawn with other columns cannot be kept, so a sideways move that
		// changes the columns builds the window again. It is a few columns wide.
		if (force || !this.bodyFresh || !sameColumns || !this.slideWindow(first, last, total, height, visibleCols)) {
			if (force) this.groupSummaries.clear();
			const fragment = createFragment();
			this.rowEls = new Map();
			const top = this.spacer(fragment, first * height);
			fragment.append(this.buildRows(first, last, this.rowPass(visibleCols)));
			const bottom = this.spacer(fragment, (total - last) * height);
			this.spacers = { top, bottom };
			this.bodyEl.replaceChildren(fragment);
		}
		this.windowStart = first;
		this.windowEnd = last;
		this.bodyFresh = true;

		// Belt and braces for the clamp above: nothing between the measurement and
		// here reads layout, so it should not have happened — but a filter or a
		// delete legitimately makes the document shorter, and putting the position
		// back lets the browser re-clamp it against the height it now has.
		if (this.scrollEl.scrollTop !== scrollTop) this.scrollEl.scrollTop = scrollTop;
		this.placeEditor();
	}

	/**
	 * Moves the window to `first`..`last` by touching only the rows that enter
	 * or leave it, and reports false when it cannot, for a full render instead.
	 *
	 * The rows that stay are left exactly where they are. Taking a row out of the
	 * tree and putting it back — which is what handing it to `replaceChildren`
	 * does — costs its style and layout all over again, and for a whole window
	 * that is most of a frame.
	 */
	private slideWindow(first: number, last: number, total: number, height: number, columns: readonly Column[]): boolean {
		const spacers = this.spacers;
		if (!spacers || spacers.top.row.parentElement !== this.bodyEl || spacers.bottom.row.parentElement !== this.bodyEl) {
			return false;
		}
		if (Math.max(first, this.windowStart) >= Math.min(last, this.windowEnd)) return false;

		for (const [position, row] of this.rowEls) {
			if (position >= first && position < last) continue;
			row.remove();
			this.rowEls.delete(position);
		}
		const pass = this.rowPass(columns);
		if (first < this.windowStart) spacers.top.row.after(this.buildRows(first, this.windowStart, pass));
		if (last > this.windowEnd) spacers.bottom.row.before(this.buildRows(this.windowEnd, last, pass));
		spacers.top.cell.style.setProperty('height', `${first * height}px`);
		spacers.bottom.cell.style.setProperty('height', `${(total - last) * height}px`);
		return true;
	}

	/** Builds the rows at display positions `from`..`to` and records them in `rowEls`. */
	private buildRows(from: number, to: number, pass: RowPass): DocumentFragment {
		const fragment = createFragment();
		for (let position = from; position < to; position++) {
			const item = this.displayItems[position];
			if (!item) continue;
			const row =
				item.kind === 'group'
					? this.renderGroupRow(fragment, item.group, item.collapsed, pass)
					: this.renderRow(fragment, item.rowIndex, pass);
			if (row) this.rowEls.set(position, row);
		}
		return fragment;
	}

	private rowPass(columns: readonly Column[]): RowPass {
		const offsets: (number | null)[] = [];
		let offset = this.host.settings.showRowNumbers ? ROW_NUMBER_WIDTH : 0;
		columns.forEach((column, visibleIndex) => {
			offsets.push(visibleIndex < this.state.pinned ? offset : null);
			offset += this.widthOf(column);
		});
		const range = this.rangeSets();
		this.rangePainted = range !== null;
		const checks = new Set(columns.filter((column) => this.isCheckColumn(column.index)).map((column) => column.index));
		return {
			columns,
			pinned: Math.min(this.state.pinned, columns.length),
			span: this.columnSpanDrawn,
			offsets,
			pills: new Set(this.state.pills),
			checks,
			search: this.state.search.trim(),
			range,
		};
	}

	/**
	 * The scrolling columns a row draws.
	 *
	 * Rows are virtualised because a file can have any number of them, and a
	 * file can have any number of columns too: two hundred of them is twelve
	 * thousand cells for one screen of rows, built again as the rows scroll. So
	 * past `COLUMN_WINDOW_MIN` a row draws its pinned columns, the columns in
	 * view and a few either side, and one empty cell spanning the rest on each
	 * side. The header, the footer and the `<col>` widths are all still there
	 * for every column, which is what keeps those empty cells the right width.
	 */
	private columnWindow(columns: readonly Column[], inView: ColumnSpan): ColumnSpan {
		if (columns.length <= COLUMN_WINDOW_MIN) return inView;
		const pinned = Math.min(this.state.pinned, columns.length);
		return {
			first: Math.max(pinned, inView.first - COLUMN_OVERSCAN),
			last: Math.min(columns.length, inView.last + COLUMN_OVERSCAN),
		};
	}

	/** The scrolling columns that are on screen, or all of them in a table too narrow to window. */
	private columnsInView(columns: readonly Column[], scrollLeft: number, width: number): ColumnSpan {
		const pinned = Math.min(this.state.pinned, columns.length);
		if (columns.length <= COLUMN_WINDOW_MIN) return { first: pinned, last: columns.length };

		let left = this.host.settings.showRowNumbers ? ROW_NUMBER_WIDTH : 0;
		let first = columns.length;
		let last = columns.length;
		for (let index = 0; index < columns.length; index++) {
			const column = columns[index];
			if (!column) continue;
			const right = left + this.widthOf(column);
			if (index >= pinned) {
				if (first === columns.length && right > scrollLeft) first = index;
				if (left >= scrollLeft + width) {
					last = index;
					break;
				}
			}
			left = right;
		}
		return { first: Math.min(first, last), last };
	}

	/** Always there, at zero height when nothing is on that side, so a scroll has one to resize. */
	private spacer(parent: DocumentFragment, height: number): Spacer {
		const row = parent.createEl('tr', { cls: 'csv-deck-spacer' });
		const cell = row.createEl('td', { attr: { colspan: String(this.columnSpan()) } });
		cell.style.setProperty('height', `${height}px`);
		return { row, cell };
	}

	private columnSpan(): number {
		return Math.max(1, this.visibleColumns().length + (this.host.settings.showRowNumbers ? 1 : 0));
	}

	/** Shows or hides the message, and with it the table it stands in for. */
	private showEmptyState(visible: boolean): void {
		this.emptyEl.toggleClass('is-visible', visible);
		// A file with no visible columns has nothing to put in a header either, and an empty
		// 56px header bar above the message is just a smudge.
		this.tableEl.toggleClass('is-hidden', visible && this.visibleColumns().length === 0);
	}

	private renderEmptyState(): void {
		this.emptyEl.empty();
		this.showEmptyState(true);
		this.renderEmptyContent(this.emptyEl);
	}

	/** Give every view one relevant next action, even when no row exists yet. */
	private renderEmptyContent(parent: HTMLElement): void {
		const action = (key: MessageKey, run: () => void) => {
			const button = parent.createEl('button', {
				text: t(key), cls: 'csv-deck-empty-action', attr: { type: 'button' },
			});
			button.addEventListener('click', run);
		};
		if (!this.doc || this.doc.rows.length === 0) {
			parent.createSpan({ text: t('fileEmpty') });
			if (this.doc && !this.host.readOnly) action('startTable', () => void this.startTable());
			return;
		}

		if ((this.isGridMode || this.isGalleryMode) && this.model.columns.length > 0 && this.visibleColumns().length === 0) {
			parent.createSpan({ text: t('allColumnsHidden') });
			action('showAllColumns', () => this.showAllColumns());
			return;
		}

		const filtering = isFiltering(this.state);
		parent.createSpan({
			text: this.hasMissingFilter() ? t('missingFilter') : filtering ? t('noRowsMatch') : t('headerOnly'),
		});
		if (filtering) action('clearFilters', () => this.clearFilters());
		else if (!this.host.readOnly && !this.model.total) action('addFirstRow', () => this.openAddRow());
	}

	private renderGroupRow(parent: DocumentFragment, group: RowGroup, collapsed: boolean, pass: RowPass): HTMLElement {
		const row = parent.createEl('tr', { cls: 'csv-deck-group-row' });
		row.dataset['group'] = group.key;
		if (collapsed) row.addClass('is-collapsed');

		const cell = row.createEl('td', {
			cls: 'csv-deck-group-cell',
			attr: { colspan: String(this.columnSpan()) },
		});
		const inner = cell.createDiv({ cls: 'csv-deck-group-inner' });

		const chevron = inner.createSpan({ cls: 'csv-deck-group-chevron' });
		setIcon(chevron, ICONS.chevronDown);

		const groupCol = this.groupColumn;
		if (groupCol && !group.empty && pass.pills.has(groupCol.key)) {
			const tone = resolveOptionTone(group.key, this.state.optionColors[groupCol.key]);
			inner.createSpan({ cls: `csv-deck-pill is-tone-${tone}`, text: group.label });
		} else {
			const label = inner.createSpan({ cls: 'csv-deck-group-label', text: group.label });
			if (group.empty) label.addClass('is-empty');
		}

		inner.createSpan({ cls: 'csv-deck-group-count', text: String(group.rows.length) });

		if (this.showSummary) {
			for (const chip of this.groupSummaryChips(group, pass.columns)) {
				const el = inner.createSpan({ cls: 'csv-deck-group-summary' });
				el.createSpan({ cls: 'csv-deck-group-summary-col', text: chip.column });
				el.createSpan({ text: chip.value });
			}
		}
		return row;
	}

	/** Up to three summaries for a group's header, over that group's rows. */
	private groupSummaryChips(group: RowGroup, columns: readonly Column[]): { column: string; value: string }[] {
		const cached = this.groupSummaries.get(group.key);
		if (cached) return cached;
		const chips: { column: string; value: string }[] = [];
		for (const column of columns) {
			const kind = this.state.summaries[column.key];
			if (!kind || kind === 'none') continue;
			const values = group.rows.map((r) => this.model.values.text(r, column));
			const result = summarize(kind, values);
			if (!result) continue;
			chips.push({ column: `${columnLabel(column)}:`, value: `${result.label} ${result.value}` });
			if (chips.length >= 3) break;
		}
		this.groupSummaries.set(group.key, chips);
		return chips;
	}

	/**
	 * The row-inspect button. Copied from one built on first use: an icon is an
	 * SVG put together from its name, and every row on every scroll has one.
	 */
	private inspectButton(parent: HTMLElement, inCell: boolean): void {
		if (!this.inspectTemplate) {
			const button = createFragment().createEl('button', {
				cls: 'csv-deck-row-inspect',
				attr: { type: 'button', tabindex: '-1', 'aria-label': t('inspectRow') },
			});
			setIcon(button, ICONS.inspect);
			setTooltip(button, t('inspectRow'));
			this.inspectTemplate = button;
		}
		const copy = this.inspectTemplate.cloneNode(true);
		if (!copy.instanceOf(HTMLElement)) return;
		if (inCell) copy.addClass('is-in-cell');
		parent.appendChild(copy);
	}

	private renderRow(parent: DocumentFragment, rowIndex: number, pass: RowPass): HTMLElement | null {
		const doc = this.doc;
		if (!doc) return null;

		const row = parent.createEl('tr', { cls: 'csv-deck-row' });
		row.dataset['row'] = String(rowIndex);
		if (this.selection.has(rowIndex)) row.addClass('is-selected');
		if (this.showInspector && this.inspectedRow === rowIndex) row.addClass('is-inspected');
		const rowTone = matchRowRuleTone(this.compiledRules, rowIndex, this.model);
		if (rowTone !== null) row.addClass('is-rule-row', `is-rule-tone-${rowTone}`);

		const showNumbers = this.host.settings.showRowNumbers;
		if (showNumbers) {
			const numberCell = row.createEl('td', { cls: 'csv-deck-number is-pinned is-pinned-start' });
			this.inspectButton(numberCell, false);
			numberCell.createSpan({ cls: 'csv-deck-number-text', text: String(rowIndex) });
		}

		const searchQuery = pass.search;
		const active = this.active;
		const rangeColumns = pass.range?.rows.has(rowIndex) ? pass.range.columns : null;

		const { pinned, span } = pass;
		pass.columns.forEach((column, visibleIndex) => {
			// Outside the columns being drawn. The first one skipped on each side
			// leaves a single cell as wide as all the ones skipped with it.
			if (visibleIndex >= pinned && (visibleIndex < span.first || visibleIndex >= span.last)) {
				if (visibleIndex === pinned || visibleIndex === span.last) {
					const skipped = visibleIndex < span.first ? span.first - pinned : pass.columns.length - span.last;
					row.createEl('td', { cls: 'csv-deck-gap', attr: { colspan: String(skipped) } });
				}
				return;
			}
			const cell = row.createEl('td', { cls: `csv-deck-cell is-${column.type}` });
			cell.dataset['col'] = String(column.index);
			const offset = pass.offsets[visibleIndex] ?? null;
			if (offset !== null) {
				cell.addClass('is-pinned');
				cell.style.setProperty('left', `${offset}px`);
			}
			if (active && active.row === rowIndex && active.column === column.index) {
				cell.addClass('is-active');
			}
			if (rangeColumns?.has(column.index)) cell.addClass('is-in-range');

			const text = this.model.values.text(rowIndex, column);
			const cellTone = matchCellRuleTone(this.compiledRules, column.key, text);
			if (cellTone !== null) cell.addClass('is-rule-cell', `is-rule-tone-${cellTone}`);

			const content = cell.createDiv({ cls: 'csv-deck-cell-content' });
			const isError = column.computed !== undefined && text === CELL_ERROR;
			const format = this.state.fieldFormats[column.key];
			const colColors = this.state.optionColors[column.key];

			// A yes-or-no column shows a box to tick; a cell in it that is neither
			// (`n/a`) stays text, and so does any cell of a computed column.
			const ticked = pass.checks.has(column.index) ? isTicked(text) : null;
			const renderedRich =
				!isError && format
					? renderRichValue(content, text, format, {
							colColors,
							searchQuery,
							interactive: format.kind === 'rating' && !this.host.readOnly && !column.computed,
							onRate: (next) => this.writeCell(rowIndex, column.index, next),
						})
					: false;
			if (renderedRich) {
				// Rich renderer populated `content`.
			} else if (ticked !== null) {
				content.addClass('has-check');
				const check = content.createSpan({ cls: 'csv-deck-check' });
				if (ticked) check.addClass('is-checked');
				if (this.host.readOnly) check.addClass('is-locked');
			} else if (!isError && pass.pills.has(column.key) && text.trim() !== '') {
				const tone = resolveOptionTone(text, colColors);
				const pill = content.createSpan({ cls: `csv-deck-pill is-tone-${tone}` });
				if (searchQuery) appendHighlighted(pill, text, searchQuery);
				else pill.setText(text);
			} else if (!isError && isUrl(text)) {
				const link = content.createSpan({ cls: 'csv-deck-link' });
				if (!Platform.isMobile) link.setAttr('title', linkHint(Platform.isMacOS));
				if (searchQuery) appendHighlighted(link, text, searchQuery);
				else link.setText(text);
				if (Platform.isMobile) {
					cell.addClass('has-open-link');
					const open = cell.createEl('button', {
						cls: 'csv-deck-cell-open-link',
						attr: { type: 'button', tabindex: '-1', 'aria-label': t('openLink') },
					});
					setIcon(open, ICONS.external);
				}
			} else if (!isError && text.includes('[[')) {
				for (const run of splitWikilinkRuns(text)) {
					if (run.kind === 'wikilink') {
						const chip = content.createSpan({ cls: 'csv-deck-wikilink' });
						chip.dataset['link'] = run.target;
						if (!Platform.isMobile) chip.setAttr('title', linkHint(Platform.isMacOS));
						if (searchQuery) appendHighlighted(chip, run.label, searchQuery);
						else chip.setText(run.label);
					} else if (searchQuery) {
						appendHighlighted(content, run.text, searchQuery);
					} else {
						content.appendText(run.text);
					}
				}
			} else if (!isError && searchQuery) {
				appendHighlighted(content, text, searchQuery);
			} else {
				content.setText(text);
			}

			if (!showNumbers && visibleIndex === 0) {
				cell.addClass('has-row-inspect');
				this.inspectButton(cell, true);
			}
			if (!column.computed) return;

			cell.addClass('is-computed');
			if (text !== CELL_ERROR) return;
			content.addClass('is-error');
			// Which row it went wrong in is the useful half — a formula is usually
			// fine everywhere except the two rows with something odd in them.
			const problem = this.model.values.problem(rowIndex, column);
			if (problem) setTooltip(cell, problem);
		});
		return row;
	}

	private delegateBody(): void {
		const component = this.host.component;

		component.registerDomEvent(this.bodyEl, 'mousedown', (event: MouseEvent) => {
			const target = asElement(event.target);
			if (!target || target.closest('.csv-deck-editor') || target.closest('.csv-deck-star')) return;
			const groupRow = target.closest<HTMLElement>('tr.csv-deck-group-row');
			if (groupRow && groupRow.dataset['group'] !== undefined) {
				event.preventDefault();
				this.toggleGroup(groupRow.dataset['group']);
				return;
			}
			if (target.closest('.csv-deck-row-inspect')) {
				event.preventDefault();
				event.stopPropagation();
				const rowIndex = this.rowFrom(target);
				if (rowIndex !== null) this.inspectRow(rowIndex);
				return;
			}
			const number = target.closest('.csv-deck-number');
			const ref = this.cellFrom(target);
			if (number) {
				// On mobile a tap on the row number opens the card sheet on `click`
				// instead of triggering during a vertical scroll.
				if (Platform.isMobile) return;
				const rowIndex = this.rowFrom(target);
				if (rowIndex !== null) this.selectRow(rowIndex, event);
				return;
			}
			if (!ref) return;
			// A right-click inside the range is about the range, so it stays.
			const range = event.button === 2 ? this.rangeSets() : null;
			if (range?.rows.has(ref.row) && range.columns.has(ref.column)) return;
			if (Platform.isMobile || event.button !== 0) {
				this.setActive(ref.row, ref.column);
				return;
			}
			// A link opens only with the modifier held: a plain press on it is a
			// press on a cell like any other, to select it, drag from it or edit it.
			if (linkKey(event) && !event.shiftKey) {
				if (target.closest('.csv-deck-link')) {
					event.preventDefault();
					this.openLink(ref);
					return;
				}
				const wikiEl = target.closest<HTMLElement>('.csv-deck-wikilink');
				const wikilink = wikiEl?.dataset['link'] ?? this.firstWikilinkInCell(ref);
				if (wikilink) {
					event.preventDefault();
					void this.host.app.workspace.openLinkText(
						wikilink,
						this.host.sourcePath,
						Keymap.isModEvent(event),
					);
					return;
				}
			}
			if (!event.shiftKey && !event.metaKey && !event.ctrlKey && target.closest('.csv-deck-check')) {
				event.preventDefault();
				if (this.selection.size > 0) {
					this.selection.clear();
					this.anchor = null;
					this.renderBody();
				}
				this.setActive(ref.row, ref.column);
				this.toggleChecks();
				return;
			}
			// A press on a cell starts a selection of cells, not of the text in them.
			event.preventDefault();
			if (event.shiftKey && this.active) {
				this.extendRange(ref);
				// The press was default-prevented, so focus has not followed it here,
				// and an editor the extension just committed took focus with it.
				this.scrollEl.focus();
			} else {
				if (this.selection.size > 0) {
					this.selection.clear();
					this.anchor = null;
					this.renderBody();
				}
				this.setActive(ref.row, ref.column);
			}
			this.startDrag();
		});

		component.registerDomEvent(this.bodyEl, 'mousemove', (event: MouseEvent) => {
			this.root.toggleClass('is-link-key', linkKey(event));
		});

		component.registerDomEvent(this.bodyEl, 'mouseover', (event: MouseEvent) => {
			const target = asElement(event.target);
			const wikiEl = target?.closest<HTMLElement>('.csv-deck-wikilink');
			if (wikiEl?.dataset['link']) {
				this.host.app.workspace.trigger('hover-link', {
					event,
					source: this.host.hoverSource,
					hoverParent: this.host.hoverParent,
					targetEl: wikiEl,
					linktext: wikiEl.dataset['link'],
					sourcePath: this.host.sourcePath,
				});
				return;
			}
			const cell = target?.closest<HTMLElement>('td[data-col]');
			if (!cell) return;
			const ref = this.cellFrom(cell);
			if (!ref) return;
			const wikilink = this.firstWikilinkInCell(ref);
			if (!wikilink) return;
			this.host.app.workspace.trigger('hover-link', {
				event,
				source: this.host.hoverSource,
				hoverParent: this.host.hoverParent,
				targetEl: cell,
				linktext: wikilink,
				sourcePath: this.host.sourcePath,
			});
		});

		// Drag a note from Obsidian's File Explorer directly onto a cell to insert [[Note]].
		let dropCell: HTMLElement | null = null;
		const clearDropCell = () => {
			dropCell?.removeClass('is-drop-cell');
			dropCell = null;
		};
		component.registerDomEvent(this.bodyEl, 'dragover', (event: DragEvent) => {
			if (this.host.readOnly) return;
			const types = event.dataTransfer?.types;
			if (!types || !Array.from(types).includes('text/plain')) return;
			const cell = asElement(event.target)?.closest<HTMLElement>('td[data-col]') ?? null;
			if (!cell) return;
			const ref = this.cellFrom(cell);
			const col = ref ? this.model.columns.find((c) => c.index === ref.column) : null;
			if (!ref || !col || col.computed) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
			if (dropCell !== cell) {
				clearDropCell();
				dropCell = cell;
				cell.addClass('is-drop-cell');
			}
		});
		component.registerDomEvent(this.bodyEl, 'dragleave', (event: DragEvent) => {
			const related = asElement(event.relatedTarget);
			if (!related || !this.bodyEl.contains(related)) clearDropCell();
		});
		component.registerDomEvent(this.bodyEl, 'drop', (event: DragEvent) => {
			clearDropCell();
			if (this.host.readOnly) return;
			const cell = asElement(event.target)?.closest<HTMLElement>('td[data-col]') ?? null;
			const ref = cell ? this.cellFrom(cell) : null;
			const col = ref ? this.model.columns.find((c) => c.index === ref.column) : null;
			if (!ref || !col || col.computed) return;
			const raw = event.dataTransfer?.getData('text/plain') ?? '';
			const wikilink = wikilinkFromDropText(raw);
			if (!wikilink) return;
			event.preventDefault();
			this.setActive(ref.row, ref.column);
			this.writeCell(ref.row, ref.column, wikilink);
		});

		component.registerDomEvent(this.bodyEl, 'dblclick', (event: MouseEvent) => {
			const target = asElement(event.target);
			if (target?.closest('.csv-deck-row-inspect')) return;
			// Each press on a box or star already updated it; the pair is not also an edit.
			if (target?.closest('.csv-deck-check') || target?.closest('.csv-deck-star')) return;
			const ref = this.cellFrom(target);
			if (ref) this.beginEdit(ref.row, ref.column);
		});

		// One tap edits a cell on a phone, and tapping the row number opens the
		// row card bottom sheet for full-field reading and editing.
		if (Platform.isMobile) {
			component.registerDomEvent(this.bodyEl, 'click', (event: MouseEvent) => {
				if (this.suppressTap) {
					this.suppressTap = false;
					return;
				}
				const target = asElement(event.target);
				if (!target || target.closest('.csv-deck-row-inspect') || target.closest('.csv-deck-star')) return;
				if (target.closest('.csv-deck-number')) {
					const rowIndex = this.rowFrom(target);
					if (rowIndex !== null) this.inspectRow(rowIndex);
					return;
				}
				const ref = this.cellFrom(target);
				if (!ref) return;
				if (target.closest('.csv-deck-cell-open-link')) {
					event.preventDefault();
					event.stopPropagation();
					this.openLink(ref);
					return;
				}
				if (target.closest('.csv-deck-check')) {
					this.setActive(ref.row, ref.column, false);
					this.toggleChecks();
					return;
				}
				this.beginEdit(ref.row, ref.column);
			});
			this.delegateLongPress();
		}

		component.registerDomEvent(this.bodyEl, 'contextmenu', (event: MouseEvent) => {
			const target = asElement(event.target);
			const rowIndex = this.rowFrom(target);
			if (rowIndex === null) return;
			event.preventDefault();
			this.openRowMenu(event, target, rowIndex);
		});
	}

	/**
	 * Long press for the row menu, on mobile only.
	 *
	 * The same job `contextmenu` does with a mouse, done from pointer events
	 * because that is the one way to get it that behaves the same on both phone
	 * platforms. A press that drifts is a scroll and a press that is short is a
	 * tap, so both cancel it; the tap that arrives after the menu has opened is
	 * swallowed, or it would open an editor behind the menu.
	 */
	private delegateLongPress(): void {
		const component = this.host.component;
		const win = this.bodyEl.win;
		let timer: number | null = null;
		let origin: { x: number; y: number } | null = null;

		const cancel = () => {
			if (timer !== null) win.clearTimeout(timer);
			timer = null;
			origin = null;
		};
		component.register(cancel);

		component.registerDomEvent(this.bodyEl, 'pointerdown', (event: PointerEvent) => {
			cancel();
			if (this.editing || event.pointerType === 'mouse') return;
			const target = asElement(event.target);
			const rowIndex = this.rowFrom(target);
			if (rowIndex === null) return;
			const current = this.writeGuard('view');
			origin = { x: event.clientX, y: event.clientY };
			timer = win.setTimeout(() => {
				timer = null;
				if (!target || !this.bodyEl.contains(target) || this.rowFrom(target) !== rowIndex || !current()) return;
				this.suppressTap = true;
				this.openRowMenu(event, target, rowIndex);
			}, LONG_PRESS_MS);
		});

		component.registerDomEvent(this.bodyEl, 'pointermove', (event: PointerEvent) => {
			if (!origin) return;
			const drift = Math.hypot(event.clientX - origin.x, event.clientY - origin.y);
			if (drift > LONG_PRESS_SLOP) cancel();
		});
		component.registerDomEvent(this.bodyEl, 'pointerup', cancel);
		component.registerDomEvent(this.bodyEl, 'pointercancel', cancel);
	}

	/** Selects what the menu is about to act on, then opens it. */
	private openRowMenu(event: MouseEvent, target: HTMLElement | null, rowIndex: number): void {
		const ref = this.cellFrom(target);
		if (ref) this.setActive(ref.row, ref.column);
		if (!this.selection.has(rowIndex)) {
			this.selection.clear();
			this.selection.add(rowIndex);
			this.anchor = rowIndex;
			this.renderBody();
		}
		this.rowMenu(event, rowIndex, ref);
	}

	private rowFrom(target: HTMLElement | null): number | null {
		const row = target?.closest<HTMLElement>('[data-row]');
		if (!row) return null;
		const index = Number(row.dataset['row']);
		return Number.isInteger(index) ? index : null;
	}

	private cellFrom(target: HTMLElement | null): CellRef | null {
		const cell = target?.closest<HTMLElement>('td[data-col]');
		const row = this.rowFrom(target);
		if (!cell || row === null) return null;
		const column = Number(cell.dataset['col']);
		return Number.isInteger(column) ? { row, column } : null;
	}

	private cellEl(row: number, column: number): HTMLElement | null {
		return this.bodyEl.querySelector<HTMLElement>(`tr[data-row="${row}"] td[data-col="${column}"]`);
	}

	// ------------------------------------------------------------------ foot

	/**
	 * The summary row: a cell per column, showing whatever that column has been
	 * asked for and inviting a choice when it has not.
	 *
	 * Computed from `model.visible`, which is the filtered rows — so a filter and
	 * a sum are one action rather than three, and the number always describes the
	 * table in front of you rather than the file behind it. The status bar already
	 * says how many rows are being hidden, and the menu says it again.
	 */
	private renderFoot(): void {
		this.footEl.empty();
		const columns = this.visibleColumns();
		this.footEl.toggleClass('is-hidden', !this.showSummary || columns.length === 0);
		if (!this.showSummary || columns.length === 0) return;

		const row = this.footEl.createEl('tr', { cls: 'csv-deck-summary-row' });
		if (this.host.settings.showRowNumbers) {
			const corner = row.createEl('th', { cls: 'csv-deck-summary-corner is-pinned is-pinned-start' });
			setIcon(corner, ICONS.sigma);
			setTooltip(corner, isFiltering(this.state) ? 'Summaries count the rows the filter leaves' : 'Summaries');
		}

		columns.forEach((column, visibleIndex) => {
			const cell = row.createEl('th', { cls: 'csv-deck-summary' });
			cell.dataset['col'] = String(column.index);
			this.pin(cell, visibleIndex);

			const kind = this.state.summaries[column.key] ?? 'none';
			const result = summarize(kind, this.columnValues(column));
			if (!result) {
				// Empty but not blank: a footer of nothing at all is a bar nobody would
				// think to click on.
				cell.createDiv({ cls: 'csv-deck-summary-content is-empty', text: '—' });
				setTooltip(cell, `Summarise ${column.name || 'this column'}`);
				return;
			}

			const content = cell.createDiv({ cls: 'csv-deck-summary-content' });
			content.createSpan({ cls: 'csv-deck-summary-label', text: summaryShortLabel(kind) || result.label });
			content.createSpan({ cls: 'csv-deck-summary-value', text: result.value });
			setTooltip(cell, `${summaryMenuLabel(kind)} · ${formatRowCount(this.model.visible.length)}`);
		});
	}

	/** One column's visible cells, in display order, computed values included. */
	private columnValues(column: Column): string[] {
		return this.model.visible.map((row) => this.model.values.text(row, column));
	}

	private delegateFoot(): void {
		this.host.component.registerDomEvent(this.footEl, 'click', (event: MouseEvent) => {
			const column = this.columnFrom(asElement(event.target));
			if (column) this.summaryMenu(event, column);
		});
	}

	private summaryMenu(event: MouseEvent, column: Column): void {
		const guarded = this.guardMenu();
		const menu = new Menu();
		const current = this.state.summaries[column.key] ?? 'none';

		if (isFiltering(this.state)) {
			menu.addItem((item) => item.setTitle(formatRowCount(this.model.visible.length)).setDisabled(true));
		}

		for (const kind of SUMMARIES) {
			// The numeric ones are offered on every column — a column of mostly
			// numbers is still worth a sum — but they are kept together, after a
			// separator, so the useful ones for a text column come first.
			if (kind === NUMERIC_SUMMARIES[0]) menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle(summaryMenuLabel(kind))
					.setChecked(kind === current)
					.onClick(guarded(() => this.setSummary(column, kind))),
			);
		}

		menu.showAtMouseEvent(event);
	}

	private setSummary(column: Column, kind: Summary): void {
		if (kind === 'none') delete this.state.summaries[column.key];
		else this.state.summaries[column.key] = kind;
		this.saveViewState();
		this.renderFoot();
		if (this.groupColumn) this.renderBody();
	}

	private renderStatus(settled = false): void {
		this.statusEl.empty();
		const doc = this.doc;
		if (!doc) {
			this.host.onStatusChange?.({ text: '', selection: null });
			return;
		}

		this.root.toggleClass('has-native-status', !Platform.isMobile && this.host.onStatusChange !== undefined);

		let selectionText: string | null = null;
		this.cancelStatsTimer();
		const area = this.isGridMode && this.rangeEnd ? this.currentArea() : null;
		if (area && cellCount(area) > 1) {
			const stats = this.rangeStatsOf(area, settled);
			const statParts = [`${t('selectedLabel')} ${cellCount(area)}`];
			if (stats && stats.numericCount > 0) {
				statParts.push(`${t('sumLabel')} ${formatStatNumber(stats.sum)}`);
				if (stats.average !== null) {
					statParts.push(`${t('avgLabel')} ${formatStatNumber(stats.average)}`);
				}
			}
			selectionText = statParts.join(' · ');
			const copyPayload = stats && stats.numericCount > 0 ? String(stats.sum) : selectionText;
			const statBtn = this.statusEl.createEl('button', {
				cls: 'csv-deck-status-selection',
				text: selectionText,
				attr: { type: 'button' },
			});
			setTooltip(statBtn, t('clickToCopyStat'));
			statBtn.addEventListener('click', () => {
				void copyText(copyPayload, t('copiedStatNotice'));
			});
			if (Platform.isMobile) return;
			this.statusEl.createSpan({ cls: 'csv-deck-status-sep', text: ' · ' });
		}

		const shown = this.model.visible.length;
		const totalCols = columnCount(doc);
		const visibleCols = this.visibleColumns().length;
		if (Platform.isMobile) {
			const compact = [
				isFiltering(this.state) ? `${shown}/${this.model.total}` : formatRowCount(this.model.total),
				formatColCount(visibleCols, this.model.columns.length),
			];
			if (this.groupColumn && !this.isBoardMode && !this.isChartMode) {
				compact.push(`${t('group')}: ${columnLabel(this.groupColumn)}`);
			}
			this.statusEl.createSpan({ text: compact.join(' · ') });
			return;
		}

		const parts = [
			isFiltering(this.state) ? `${shown} / ${formatRowCount(this.model.total)}` : formatRowCount(this.model.total),
			visibleCols < this.model.columns.length
				? formatColCount(visibleCols, this.model.columns.length)
				: formatColCount(totalCols),
			describeDelimiter(doc.delimiter),
		];

		if (this.groupColumn && !this.isBoardMode && !this.isChartMode) {
			parts.push(`${t('group')}: ${columnLabel(this.groupColumn)}`);
		}

		const sort = this.describeSort();
		if (sort) parts.push(`${t('sort')}: ${sort}`);

		const text = parts.join(' · ');
		this.statusEl.createSpan({ text });
		this.host.onStatusChange?.({ text, selection: selectionText });
	}

	/**
	 * The totals of a range, or null while a large one is still being dragged out.
	 *
	 * Totalling reads and parses every cell in the range, and the range changes
	 * on every arrow key and every pixel of a drag. A million cells is a tenth of
	 * a second each time, so past `LIVE_STATS_CELLS` the count is shown at once
	 * and the sum follows when the selection has stopped moving.
	 */
	private rangeStatsOf(area: RangeArea, settled: boolean): SelectionStats | null {
		const order = this.visibleRowOrder();
		const key = `${this.docVersion} ${area.top} ${area.rows.length} ${area.columns.join(',')}`;
		const known = this.rangeStats;
		if (known && known.order === order && known.key === key) return known.stats;

		if (!settled && cellCount(area) > LIVE_STATS_CELLS) {
			this.statsTimer = this.scrollEl.win.setTimeout(() => {
				this.statsTimer = null;
				this.renderStatus(true);
			}, STATS_SETTLE_MS);
			return null;
		}

		const colsByIndex = new Map(this.model.columns.map((column) => [column.index, column]));
		const values: string[] = [];
		for (const row of area.rows) {
			for (const colIndex of area.columns) {
				const column = colsByIndex.get(colIndex);
				if (column) values.push(this.model.values.text(row, column));
			}
		}
		const stats = summarizeSelection(values);
		this.rangeStats = { order, key, stats };
		return stats;
	}

	private cancelStatsTimer(): void {
		if (this.statsTimer === null) return;
		this.scrollEl.win.clearTimeout(this.statsTimer);
		this.statsTimer = null;
	}

	/** "status ↑, then year ↓", or null when nothing is sorted. */
	private describeSort(): string | null {
		const parts: string[] = [];
		for (const entry of this.state.sort) {
			const column = this.model.columns.find((candidate) => candidate.index === entry.column);
			if (!column) continue;
			parts.push(`${columnLabel(column)} ${entry.descending ? '↓' : '↑'}`);
		}
		if (parts.length === 0) return null;
		return parts.join(', then ');
	}

	// ----------------------------------------------------------- interaction

	/**
	 * `focus` is false only when an editor is about to take the focus anyway.
	 * Moving it to the scroll container first and to a textarea a line later is
	 * two focus changes in one gesture, and a phone answers that by opening the
	 * keyboard and immediately closing it again.
	 *
	 * A new active cell is a new selection of one, unless `keepRange` says the
	 * range it starts is staying, which only an edit of the same cell does.
	 */
	private setActive(row: number, column: number, focus = true, keepRange = false): void {
		this.commitEdit();
		const previous = this.active;
		if (previous) this.cellEl(previous.row, previous.column)?.removeClass('is-active');
		this.active = { row, column };
		if (!keepRange) this.rangeEnd = null;
		this.cellEl(row, column)?.addClass('is-active');
		this.paintRange();
		if (this.showInspector && this.inspectedRow !== row) {
			this.inspector.commitPendingEdit();
			this.inspectedRow = row;
			this.renderInspector();
		}
		if (focus) this.scrollEl.focus();
	}

	private selectRow(rowIndex: number, event: MouseEvent): void {
		if (event.shiftKey && this.anchor !== null) {
			this.selection.clear();
			for (const row of rowSpan(this.visibleRowOrder(), this.anchor, rowIndex)) this.selection.add(row);
		} else if (event.metaKey || event.ctrlKey) {
			if (this.selection.has(rowIndex)) this.selection.delete(rowIndex);
			else this.selection.add(rowIndex);
			this.anchor = rowIndex;
		} else {
			this.selection.clear();
			this.selection.add(rowIndex);
			this.anchor = rowIndex;
		}
		this.rangeEnd = null;

		const visible = this.visibleColumns();
		const firstVisible = visible[0];
		if (firstVisible) {
			const activeVisible = visible.find((col) => col.index === this.active?.column);
			const column = activeVisible ? activeVisible.index : firstVisible.index;
			this.active = { row: rowIndex, column };
		}

		if (this.showInspector && this.inspectedRow !== rowIndex) {
			this.inspector.commitPendingEdit();
			this.inspectedRow = rowIndex;
		}

		this.renderBody();
		this.renderStatus();
		if (this.showInspector) this.renderInspector();
		this.scrollEl.focus({ preventScroll: true });
	}

	// ----------------------------------------------------------------- range

	/** The rectangle from the active cell to the far corner, or null when there is no active cell on screen. */
	private currentArea(): RangeArea | null {
		const active = this.active;
		if (!active) return null;
		const columns = this.visibleColumns().map((column) => column.index);
		return rangeArea(this.visibleRowOrder(), columns, active, this.rangeEnd ?? active);
	}

	private rangeSets(): RowPass['range'] {
		if (!this.rangeEnd) return null;
		const area = this.currentArea();
		if (!area || cellCount(area) <= 1) return null;
		return { rows: new Set(area.rows), columns: new Set(area.columns) };
	}

	/** Marks the range on the rows already rendered, without building any of them again. */
	private paintRange(): void {
		const range = this.rangeSets();
		if (!range && !this.rangePainted) return;
		this.rangePainted = range !== null;
		for (const row of this.rowEls.values()) {
			const columns = range?.rows.has(Number(row.dataset['row'])) ? range.columns : null;
			for (const cell of Array.from(row.querySelectorAll<HTMLElement>('td[data-col]'))) {
				cell.toggleClass('is-in-range', columns?.has(Number(cell.dataset['col'])) ?? false);
			}
		}
		this.renderStatus();
	}

	private extendRange(to: CellRef): void {
		const active = this.active;
		if (!active) {
			this.setActive(to.row, to.column);
			return;
		}
		const current = this.rangeEnd ?? active;
		if (current.row === to.row && current.column === to.column) return;
		this.commitEdit();
		this.rangeEnd = to.row === active.row && to.column === active.column ? null : to;
		if (this.selection.size > 0) {
			this.selection.clear();
			this.anchor = null;
			this.renderBody();
		} else {
			this.paintRange();
		}
		if (this.showInspector && this.inspectedRow !== to.row) {
			this.inspector.commitPendingEdit();
			this.inspectedRow = to.row;
			this.renderInspector();
		}
	}

	/** Shift with an arrow: moves the far corner, and keeps it on screen. */
	private moveRangeEnd(rowDelta: number, columnDelta: -1 | 0 | 1): void {
		const active = this.active;
		if (!active) return;
		const from = this.rangeEnd ?? active;
		const order = this.visibleRowOrder();
		const at = order.indexOf(from.row);
		if (at < 0) return;
		const row = order[clamp(at + rowDelta, 0, order.length - 1)];
		if (row === undefined) return;
		const column = columnDelta === 0 ? from.column : this.adjacentVisibleColumn(from.column, columnDelta);
		this.scrollRowIntoView(row);
		this.scrollColumnIntoView(column);
		this.extendRange({ row, column });
	}

	private selectAllCells(): void {
		const order = this.visibleRowOrder();
		const columns = this.visibleColumns();
		const first = order[0];
		const last = order[order.length - 1];
		const left = columns[0];
		const right = columns[columns.length - 1];
		if (first === undefined || last === undefined || !left || !right) return;
		this.setActive(first, left.index);
		this.extendRange({ row: last, column: right.index });
	}

	/**
	 * Follows the pointer from a press on a cell until the button comes up,
	 * moving the far corner of the range to whichever cell is under it. Past the
	 * edge of the table it scrolls, a frame at a time and faster the further out
	 * the pointer is, so a range can be dragged longer than the screen.
	 */
	private startDrag(): void {
		this.stopDrag?.();
		const win = this.scrollEl.win;
		const doc = this.scrollEl.doc;
		let pointer: { x: number; y: number } | null = null;
		let frame: number | null = null;

		const tick = () => {
			frame = null;
			if (!pointer) return;
			// From the client box, not the bounding one: the scrollbars sit inside
			// the bounding box, and a point over one of them is over no cell.
			const box = this.scrollEl.getBoundingClientRect();
			const inner = { top: box.top + this.scrollEl.clientTop, left: box.left + this.scrollEl.clientLeft };
			const top = inner.top + this.headEl.offsetHeight;
			const bottom = inner.top + this.scrollEl.clientHeight - this.footEl.offsetHeight;
			const pinned = this.host.settings.showRowNumbers ? ROW_NUMBER_WIDTH : 0;
			const left = inner.left + pinned;
			const right = inner.left + this.scrollEl.clientWidth;
			const ref = this.cellFrom(
				asElement(doc.elementFromPoint(clamp(pointer.x, left + 1, right - 2), clamp(pointer.y, top + 1, bottom - 2))),
			);
			if (ref) this.extendRange(ref);

			const dy = pointer.y > bottom ? pointer.y - bottom : pointer.y < top ? pointer.y - top : 0;
			const dx = pointer.x > right ? pointer.x - right : pointer.x < left ? pointer.x - left : 0;
			if (dy === 0 && dx === 0) return;
			this.scrollEl.scrollTop += clamp(dy, -DRAG_SCROLL_MAX, DRAG_SCROLL_MAX);
			this.scrollEl.scrollLeft += clamp(dx, -DRAG_SCROLL_MAX, DRAG_SCROLL_MAX);
			frame = win.requestAnimationFrame(tick);
		};
		const move = (event: MouseEvent) => {
			// The button came up outside the window, where no mouseup reaches us.
			if ((event.buttons & 1) === 0) {
				this.stopDrag?.();
				return;
			}
			pointer = { x: event.clientX, y: event.clientY };
			if (frame === null) frame = win.requestAnimationFrame(tick);
		};
		const up = () => this.stopDrag?.();

		win.addEventListener('mousemove', move);
		win.addEventListener('mouseup', up);
		this.stopDrag = () => {
			win.removeEventListener('mousemove', move);
			win.removeEventListener('mouseup', up);
			if (frame !== null) win.cancelAnimationFrame(frame);
			frame = null;
			this.stopDrag = null;
		};
	}

	/** What the screen shows in a cell: the file's text, or what a formula made of it. */
	private cellText(row: number, column: Column): string {
		if (column.computed || !this.doc) return this.model.values.text(row, column);
		return cellValue(this.doc, row, column.index);
	}

	/**
	 * The cells a copy takes: the range when there is one, else the selected
	 * rows across every visible column, else the active cell.
	 */
	private copyTarget(): { rows: number[]; columns: Column[] } | null {
		const area = this.currentArea();
		const visible = this.visibleColumns();
		if (area && cellCount(area) > 1) {
			const inArea = new Set(area.columns);
			return { rows: area.rows, columns: visible.filter((column) => inArea.has(column.index)) };
		}
		if (this.selection.size > 0) {
			return { rows: this.selectedRows(), columns: visible };
		}
		if (!area) return null;
		return { rows: area.rows, columns: visible.filter((column) => column.index === area.columns[0]) };
	}

	private selectedRows(): number[] {
		return this.visibleRowOrder().filter((row) => this.selection.has(row));
	}

	private onCopy(event: ClipboardEvent, cut: boolean): void {
		if (this.editor || isTextInput(event.target) || !event.clipboardData) return;
		const target = this.copyTarget();
		if (!target || target.rows.length === 0 || target.columns.length === 0) return;
		event.preventDefault();
		const rows = target.rows.map((row) => target.columns.map((column) => this.cellText(row, column)));
		event.clipboardData.setData('text/plain', toTsv(rows));
		if (!cut) return;
		if (this.host.readOnly) {
			new Notice(t('editingOffCutNotice'));
			return;
		}
		const writes: CellWrite[] = [];
		for (const row of target.rows) {
			for (const column of target.columns) {
				if (!column.computed) writes.push({ row, column: column.index, value: '' });
			}
		}
		this.writeCells(writes);
	}

	private onPaste(event: ClipboardEvent): void {
		if (this.editor || isTextInput(event.target) || !event.clipboardData) return;
		const area = this.currentArea();
		if (!area) return;
		event.preventDefault();
		if (this.host.readOnly) {
			new Notice(t('editingOffNotice'));
			return;
		}

		const block = parseTsv(event.clipboardData.getData('text/plain'));
		const plan = planPaste(block, this.visibleRowOrder(), this.visibleColumns(), area);
		if (plan.writes.length === 0 && plan.skipped === 0) return;
		const active = this.active;
		if (active && plan.end) {
			this.rangeEnd = plan.end.row === active.row && plan.end.column === active.column ? null : plan.end;
		}
		this.writeCells(plan.writes);

		const notes: string[] = [];
		if (plan.cutRows > 0 || plan.cutColumns > 0) notes.push(formatPasteClippedNotice(plan.cutRows, plan.cutColumns));
		if (plan.skipped > 0) notes.push(formatPasteSkippedNotice(plan.skipped));
		if (notes.length > 0) new Notice(notes.join(' '));
	}

	/** One value into every cell of a range that has cells of its own. */
	private areaWrites(area: RangeArea, value: string): CellWrite[] {
		const computed = new Set(
			this.visibleColumns()
				.filter((column) => column.computed)
				.map((column) => column.index),
		);
		const writes: CellWrite[] = [];
		for (const row of area.rows) {
			for (const column of area.columns) {
				if (!computed.has(column)) writes.push({ row, column, value });
			}
		}
		return writes;
	}

	/** Many cells as one change: one save, one undo step, one render. */
	private writeCells(writes: readonly CellWrite[]): void {
		if (this.host.readOnly || !this.doc) return;
		let changed = false;
		for (const write of writes) {
			if (setCell(this.doc, write.row, write.column, write.value)) changed = true;
		}
		if (changed) this.documentChanged();
		this.renderRows();

		// A sort on a column just written can move those rows apart, and the
		// rectangle between the same two corners would then take in rows that
		// were never touched. Better no range than one that is not what was done.
		if (!this.rangeEnd || writes.length === 0) return;
		const written = new Set(writes.map((write) => write.row));
		const area = this.currentArea();
		if (!area || area.rows.length !== written.size || area.rows.some((row) => !written.has(row))) {
			this.rangeEnd = null;
			this.paintRange();
		}
	}

	/**
	 * Global keyboard navigation across the CSV Deck view:
	 * - `Alt+1/2/3`: switch between Table, Gallery, and Board views.
	 * - `Alt+I`: toggle the Row Card Inspector.
	 * - `Alt+N`: open the New Row card modal.
	 * - With the inspector open: `Alt+←/→/↑/↓` steps cards from anywhere (even
	 *   while typing), `[` / `]` steps cards when not typing, and plain arrows
	 *   step cards in Gallery/Board or expanded card mode.
	 * - When focus is on the toolbar or outside the table/cards, arrow keys
	 *   immediately resume navigating the active view.
	 */
	private onWorkspaceKeyDown(event: KeyboardEvent): void {
		if (event.defaultPrevented || event.isComposing || event.key === 'Process') return;
		const typing = isTextInput(event.target);

		if (event.altKey && !event.metaKey && !event.ctrlKey) {
			const key = event.key.toLowerCase();
			if (key === 'i') {
				event.preventDefault();
				this.toggleInspector();
				return;
			}
			if (!typing && key === 'n') {
				event.preventDefault();
				this.openAddRow();
				return;
			}
			if (!typing && (event.code === 'Digit1' || event.key === '1')) {
				event.preventDefault();
				this.setMode('grid');
				return;
			}
			if (!typing && (event.code === 'Digit2' || event.key === '2')) {
				event.preventDefault();
				this.setMode('gallery');
				return;
			}
			if (!typing && (event.code === 'Digit3' || event.key === '3')) {
				event.preventDefault();
				this.setMode('board');
				return;
			}
			if (!typing && (event.code === 'Digit4' || event.key === '4')) {
				event.preventDefault();
				this.setMode('chart');
				return;
			}
			if (this.showInspector) {
				if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
					event.preventDefault();
					this.inspector.stepBy(-1);
					return;
				}
				if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
					event.preventDefault();
					this.inspector.stepBy(1);
					return;
				}
			}
		}

		if (typing || event.metaKey || event.ctrlKey || event.altKey) return;

		if (event.key === '?') {
			event.preventDefault();
			this.openShortcuts();
			return;
		}

		if (this.showInspector) {
			if (event.key === '[') {
				event.preventDefault();
				this.inspector.stepBy(-1);
				return;
			}
			if (event.key === ']') {
				event.preventDefault();
				this.inspector.stepBy(1);
				return;
			}
			if (this.isBoardMode || this.isGalleryMode || this.inspector.isExpanded) {
				if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
					event.preventDefault();
					this.inspector.stepBy(-1);
					return;
				}
				if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
					event.preventDefault();
					this.inspector.stepBy(1);
					return;
				}
			}
		}

		// When a popover or the inspector itself holds focus, let it own arrows.
		if (this.fieldPicker.isOpen || this.filterBuilder.isOpen || this.isChartMode) return;
		if (this.showInspector && this.inspector.containsFocus()) return;

		const isNavKey =
			event.key === 'ArrowDown' ||
			event.key === 'ArrowUp' ||
			event.key === 'ArrowLeft' ||
			event.key === 'ArrowRight' ||
			event.key === 'PageDown' ||
			event.key === 'PageUp' ||
			event.key === 'Home' ||
			event.key === 'End';
		if (!isNavKey) return;

		const target = asElement(event.target);
		if (this.isGridMode) {
			// If focus was sitting on a toolbar button or view container, jump right
			// into navigating the table so arrow keys never feel dead.
			if (!target || !this.scrollEl.contains(target)) {
				this.scrollEl.focus({ preventScroll: true });
				this.onKeyDown(event);
			}
			return;
		}

		if (this.isBoardMode) {
			if (!target || !target.closest('.csv-deck-board-card')) {
				event.preventDefault();
				this.board.focusCard(this.inspectedRow ?? this.active?.row ?? null);
			}
			return;
		}

		if (this.isGalleryMode) {
			if (!target || !target.closest('.csv-deck-gallery-card')) {
				event.preventDefault();
				this.gallery.focusCard(this.inspectedRow ?? this.active?.row ?? null);
			}
		}
	}

	private onKeyDown(event: KeyboardEvent): void {
		if (this.editor || event.isComposing || event.key === 'Process') return;
		// The filter boxes live in the thead, which is inside the scroll container
		// this listener is on. Without this, typing into one is also a printable
		// key arriving at the grid, which starts an edit on the selected cell.
		if (isTextInput(event.target)) return;
		// Let inspector card-stepping shortcuts bubble to `onWorkspaceKeyDown`.
		if (this.showInspector) {
			if (
				event.altKey &&
				!event.metaKey &&
				!event.ctrlKey &&
				(event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown')
			) {
				return;
			}
			if (!event.metaKey && !event.ctrlKey && !event.altKey && (event.key === '[' || event.key === ']')) {
				return;
			}
		}
		if (event.altKey) return;

		if (event.key === 'Escape') {
			if (this.rangeEnd) {
				this.rangeEnd = null;
				this.paintRange();
				return;
			}
			if (this.selection.size > 0) {
				this.selection.clear();
				this.renderBody();
				return;
			}
			if (this.showInspector) {
				event.preventDefault();
				this.closeInspector();
			}
			return;
		}

		if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'a') {
			event.preventDefault();
			this.selectAllCells();
			return;
		}

		const active = this.active;
		if (!active) {
			const activatesGrid =
				event.key === 'ArrowDown' ||
				event.key === 'ArrowUp' ||
				event.key === 'ArrowLeft' ||
				event.key === 'ArrowRight' ||
				event.key === 'PageDown' ||
				event.key === 'PageUp' ||
				event.key === 'Home' ||
				event.key === 'End' ||
				event.key === 'Enter' ||
				event.key === ' ';
			if (!activatesGrid) return;
			const order = this.visibleRowOrder();
			const firstCol = this.visibleColumns()[0];
			const fallbackRow =
				(this.inspectedRow !== null && order.includes(this.inspectedRow) ? this.inspectedRow : undefined) ??
				this.selection.values().next().value ??
				order[0];
			if (fallbackRow === undefined || !firstCol) return;
			event.preventDefault();
			this.scrollRowIntoView(fallbackRow);
			this.scrollColumnIntoView(firstCol.index);
			this.setActive(fallbackRow, firstCol.index);
			return;
		}

		if (event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
			if (event.key === ' ') {
				event.preventDefault();
				this.selection.clear();
				this.selection.add(active.row);
				this.anchor = active.row;
				this.rangeEnd = null;
				this.renderBody();
				this.renderStatus();
				return;
			}
			const step = SHIFT_STEPS[event.key];
			if (step) {
				event.preventDefault();
				this.moveRangeEnd(step.page ? step.rows * this.pageSize() : step.rows, step.columns);
				return;
			}
		}

		const mod = event.metaKey || event.ctrlKey;
		const visibleCols = this.visibleColumns();
		const firstColIndex = visibleCols[0]?.index ?? active.column;
		const lastColIndex = visibleCols[visibleCols.length - 1]?.index ?? active.column;
		const clearRowSelection = () => {
			if (this.selection.size === 0) return;
			this.selection.clear();
			this.anchor = null;
			this.renderBody();
		};

		switch (event.key) {
			case ' ':
				if (!mod) {
					event.preventDefault();
					if (this.toggleChecks()) return;
					if (this.showInspector && this.inspectedRow === active.row) this.closeInspector();
					else this.inspectRow(active.row);
					return;
				}
				break;
			case 'ArrowDown':
				event.preventDefault();
				clearRowSelection();
				if (mod) this.moveToEdgeRow('last', active.column);
				else this.moveActiveRow(active.row, 1, active.column);
				return;
			case 'ArrowUp':
				event.preventDefault();
				clearRowSelection();
				if (mod) this.moveToEdgeRow('first', active.column);
				else this.moveActiveRow(active.row, -1, active.column);
				return;
			case 'ArrowRight':
				event.preventDefault();
				clearRowSelection();
				this.moveActiveRow(active.row, 0, mod ? lastColIndex : this.adjacentVisibleColumn(active.column, 1));
				return;
			case 'ArrowLeft':
				event.preventDefault();
				clearRowSelection();
				this.moveActiveRow(active.row, 0, mod ? firstColIndex : this.adjacentVisibleColumn(active.column, -1));
				return;
			case 'Home':
				event.preventDefault();
				clearRowSelection();
				if (mod) this.moveToEdgeRow('first', firstColIndex);
				else this.moveActiveRow(active.row, 0, firstColIndex);
				return;
			case 'End':
				event.preventDefault();
				clearRowSelection();
				if (mod) this.moveToEdgeRow('last', lastColIndex);
				else this.moveActiveRow(active.row, 0, lastColIndex);
				return;
			case 'PageDown':
				event.preventDefault();
				clearRowSelection();
				this.moveActiveRow(active.row, this.pageSize(), active.column);
				return;
			case 'PageUp':
				event.preventDefault();
				clearRowSelection();
				this.moveActiveRow(active.row, -this.pageSize(), active.column);
				return;
			case 'Tab':
				event.preventDefault();
				clearRowSelection();
				this.moveActiveRow(active.row, 0, this.adjacentVisibleColumn(active.column, event.shiftKey ? -1 : 1));
				return;
			case 'Enter':
			case 'F2':
				event.preventDefault();
				this.beginEdit(active.row, active.column);
				return;
			case 'Delete':
			case 'Backspace': {
				event.preventDefault();
				// No area means the active cell is filtered out or in a hidden column:
				// not something to clear without being able to see it.
				const area = this.currentArea();
				if (!area) return;
				if (cellCount(area) > 1) this.writeCells(this.areaWrites(area, ''));
				else this.writeCell(active.row, active.column, '');
				return;
			}
			default:
				break;
		}

		// A printable key starts an edit containing that key, the way every
		// spreadsheet since VisiCalc has behaved.
		if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
			event.preventDefault();
			this.beginEdit(active.row, active.column, event.key);
		}
	}

	private jumpToFirstVisibleRow(preferredColumn?: number): void {
		if (this.isChartMode) return;
		if (this.isBoardMode) {
			this.board.focusCard(null);
			return;
		}
		if (this.isGalleryMode) {
			this.gallery.focusCard(null);
			return;
		}
		const firstRow = this.visibleRowOrder()[0];
		const visibleCols = this.visibleColumns();
		const targetCol =
			(preferredColumn !== undefined && visibleCols.some((c) => c.index === preferredColumn)
				? preferredColumn
				: visibleCols[0]?.index) ?? null;
		if (firstRow !== undefined && targetCol !== null) {
			this.scrollRowIntoView(firstRow);
			this.scrollColumnIntoView(targetCol);
			this.setActive(firstRow, targetCol);
		} else {
			this.scrollEl.focus({ preventScroll: true });
		}
	}

	private moveToEdgeRow(edge: 'first' | 'last', column: number): void {
		const order = this.visibleRowOrder();
		if (order.length === 0) return;
		const row = edge === 'first' ? order[0] : order[order.length - 1];
		if (row === undefined) return;
		this.scrollRowIntoView(row);
		this.scrollColumnIntoView(column);
		this.setActive(row, column);
	}

	private pageSize(): number {
		return Math.max(1, Math.floor(this.scrollEl.clientHeight / this.rowHeight) - 1);
	}

	private adjacentVisibleColumn(currentColumn: number, delta: -1 | 1): number {
		const visible = this.visibleColumns();
		if (visible.length === 0) return currentColumn;
		const at = visible.findIndex((column) => column.index === currentColumn);
		if (at < 0) return visible[0]?.index ?? currentColumn;
		const next = visible[clamp(at + delta, 0, visible.length - 1)];
		return next ? next.index : currentColumn;
	}

	private moveActiveRow(currentRow: number, delta: number, column: number): void {
		const order = this.visibleRowOrder();
		if (order.length === 0) return;
		const at = order.indexOf(currentRow);
		const targetIndex = at < 0 ? 0 : clamp(at + delta, 0, order.length - 1);
		const row = order[targetIndex];
		if (row === undefined) return;
		this.scrollRowIntoView(row);
		this.scrollColumnIntoView(column);
		this.setActive(row, column);
	}

	private scrollColumnIntoView(columnIndex: number): void {
		const visible = this.visibleColumns();
		const visibleIndex = visible.findIndex((column) => column.index === columnIndex);
		if (visibleIndex < 0 || this.pinnedOffset(visibleIndex) !== null) return;

		const pinnedCount = Math.min(this.state.pinned, visible.length);
		let pinnedWidth = this.host.settings.showRowNumbers ? ROW_NUMBER_WIDTH : 0;
		for (let i = 0; i < pinnedCount; i++) {
			const column = visible[i];
			if (column) pinnedWidth += this.widthOf(column);
		}

		let colLeft = this.host.settings.showRowNumbers ? ROW_NUMBER_WIDTH : 0;
		for (let i = 0; i < visibleIndex; i++) {
			const column = visible[i];
			if (column) colLeft += this.widthOf(column);
		}
		const target = visible[visibleIndex];
		if (!target) return;
		const colRight = colLeft + this.widthOf(target);

		const viewLeft = this.scrollEl.scrollLeft + pinnedWidth;
		const viewRight = this.scrollEl.scrollLeft + this.scrollEl.clientWidth;
		if (colLeft < viewLeft) {
			this.scrollEl.scrollLeft = Math.max(0, colLeft - pinnedWidth);
		} else if (colRight > viewRight) {
			this.scrollEl.scrollLeft = colRight - this.scrollEl.clientWidth;
		}
	}

	private scrollRowIntoView(rowIndex: number): void {
		const position = this.displayPositionOf(rowIndex);
		if (position >= 0) this.scrollIntoView(position);
	}

	private scrollIntoView(position: number): void {
		const height = this.rowHeight;
		// Both bars float over the rows, so the room a row has to be visible in is
		// what is left between them.
		const headHeight = this.headEl.offsetHeight;
		const footHeight = this.footEl.offsetHeight;
		const top = position * height;
		const viewTop = this.scrollEl.scrollTop;
		const viewBottom = viewTop + this.scrollEl.clientHeight - headHeight - footHeight;

		if (top < viewTop) this.scrollEl.scrollTop = top;
		else if (top + height > viewBottom) {
			this.scrollEl.scrollTop = top + height + headHeight + footHeight - this.scrollEl.clientHeight;
		} else if (position < this.windowStart || position >= this.windowEnd) {
			this.renderBody(false);
		}
	}

	// ---------------------------------------------------------------- fields

	/** What a column's values say about editing it, worked out once per version of the document. */
	private facts(column: number): { version: number; options?: string[]; words?: BooleanWords } {
		let facts = this.columnFacts.get(column);
		if (!facts || facts.version !== this.docVersion) {
			facts = { version: this.docVersion };
			this.columnFacts.set(column, facts);
		}
		return facts;
	}

	/** Every body cell of one column of the file, as written. */
	private fileColumnValues(column: number): string[] {
		const doc = this.doc;
		const values: string[] = [];
		if (!doc) return values;
		for (let row = 1; row < doc.rows.length; row++) values.push(cellValue(doc, row, column));
		return values;
	}

	private optionsForColumnKey(columnKey: string): string[] {
		const column = this.model.columns.find((candidate) => candidate.key === columnKey);
		if (!column || column.computed) return [];
		const facts = this.facts(column.index);
		return (facts.options ??= columnOptions(this.fileColumnValues(column.index)));
	}

	/**
	 * Whether a column shows its cells as checkboxes: a yes-or-no column with at
	 * least one yes or no in it. One set to that type by hand whose cells say
	 * `x` has no spelling to write, and stays text rather than guess one.
	 */
	private isCheckColumn(index: number): boolean {
		const column = this.model.columns.find((candidate) => candidate.index === index);
		if (column?.type !== 'boolean' || column.computed) return false;
		const words = this.booleanWordsOf(index);
		return words.on !== null || words.off !== null;
	}

	private booleanWordsOf(column: number): BooleanWords {
		const facts = this.facts(column);
		return (facts.words ??= booleanWords(this.fileColumnValues(column)));
	}

	/**
	 * Space, or a press on a checkbox: flips the active cell's box. With a range,
	 * every box in it is set to the state the active one is flipped to, so a
	 * mixed range ends up all one way. False when the active cell has no box.
	 */
	private toggleChecks(): boolean {
		const active = this.active;
		const doc = this.doc;
		if (!active || !doc || this.host.readOnly || !this.isCheckColumn(active.column)) return false;
		const ticked = isTicked(cellValue(doc, active.row, active.column));
		if (ticked === null) return false;

		// No area means the active cell is filtered out or in a hidden column, and
		// a box the user cannot see is not one to flip.
		const area = this.currentArea();
		if (!area) return true;
		const rows = cellCount(area) > 1 ? area.rows : [active.row];
		const columns = cellCount(area) > 1 ? area.columns : [active.column];
		const writes: CellWrite[] = [];
		for (const column of columns) {
			if (!this.isCheckColumn(column)) continue;
			const words = this.booleanWordsOf(column);
			for (const row of rows) {
				const value = cellValue(doc, row, column);
				if (isTicked(value) !== ticked) continue;
				const next = toggledValue(value, words);
				if (next !== null) writes.push({ row, column, value: next });
			}
		}
		this.writeCells(writes);
		return true;
	}

	private firstWikilinkInCell(ref: CellRef): string | null {
		const column = this.model.columns.find((candidate) => candidate.index === ref.column);
		if (!column) return null;
		const text = this.model.values.text(ref.row, column);
		if (!text.includes('[[')) return null;
		const links = extractLinks(text);
		return links.find((link) => link.kind === 'wikilink')?.target ?? null;
	}

	private openLink(ref: CellRef): void {
		const column = this.model.columns.find((candidate) => candidate.index === ref.column);
		if (!column) return;
		const url = this.model.values.text(ref.row, column).trim();
		if (isUrl(url)) this.scrollEl.win.open(url, '_blank');
	}

	private closeSuggest(): void {
		this.suggest?.destroy();
		this.suggest = null;
		this.noteSuggest?.destroy();
		this.noteSuggest = null;
	}

	// --------------------------------------------------------------- editing

	/** The focused textarea lives outside the recycled tbody, even while its cell is off screen. */
	private placeEditor(): void {
		const input = this.editor;
		const ref = this.editing;
		if (!input || !ref) return;
		const cell = this.cellEl(ref.row, ref.column);
		input.toggleClass('is-offscreen', !cell);
		if (cell) {
			cell.addClass('is-editing');
			const rect = cell.getBoundingClientRect();
			const viewport = this.scrollEl.getBoundingClientRect();
			input.toggleClass('is-pinned', cell.hasClass('is-pinned'));
			input.setCssProps({
				left: `${rect.left - viewport.left + this.scrollEl.scrollLeft}px`,
				top: `${rect.top - viewport.top + this.scrollEl.scrollTop}px`,
				width: `${rect.width}px`,
			});
		}
		this.suggest?.place();
		this.noteSuggest?.place();
	}

	private beginEdit(row: number, column: number, initial?: string, forceText = false): void {
		const doc = this.doc;
		if (this.host.readOnly || !doc) return;

		// A computed cell has no text of its own to change. Saying so beats an
		// editor that accepts a value and throws it away on the next render.
		const target = this.model.columns.find((candidate) => candidate.index === column);
		if (target?.computed) {
			this.setActive(row, column);
			new Notice(t('computedCellNotice'));
			return;
		}

		// In a wide table only the columns in view are drawn, and the cell to edit
		// may have been scrolled out of them since it was selected.
		if (!this.cellEl(row, column)) {
			this.scrollColumnIntoView(column);
			this.renderBody(false);
		}

		// Multi-select columns open a 1-click tag toggle menu right under the cell
		// unless the user started typing directly or asked for raw text editing.
		if (!forceText && initial === undefined && target && this.state.fieldFormats[target.key]?.kind === 'multiSelect') {
			const cell = this.cellEl(row, column);
			if (cell) {
				this.commitEdit();
				this.setActive(row, column, false, false);
				this.openMultiSelectCellMenu(cell, row, target);
				return;
			}
		}

		this.commitEdit();
		// Editing the cell a range starts from keeps the range, for Mod+Enter to fill.
		const same = this.active?.row === row && this.active.column === column;
		this.setActive(row, column, false, same);

		const cell = this.cellEl(row, column);
		if (!cell) return;

		// `enterkeyhint` is what puts a "done" key on a phone's keyboard rather than
		// a newline glyph, which is what Enter does here: Shift+Enter is the newline.
		const input = this.scrollEl.createEl('textarea', {
			cls: 'csv-deck-editor',
			attr: { rows: '1', spellcheck: 'false', enterkeyhint: 'done',
				'aria-label': `${formatRowNumber(row)} · ${target ? columnLabel(target) : column + 1}` },
		});
		input.value = initial ?? cellValue(doc, row, column);
		this.editor = input;
		this.editing = { row, column };
		this.placeEditor();

		// The editor floats over the rows below rather than pushing them down: the
		// row height is what the virtualised body counts in, and a row that grew
		// while it was being edited would put every row under it in the wrong place.
		const grow = () => {
			// Back to one row first: `scrollHeight` is never less than the height the
			// element already has, so measuring a shrinking value without this would
			// leave the editor at its high-water mark.
			input.style.setProperty('height', `${this.rowHeight - 1}px`);
			input.style.setProperty('height', `${input.scrollHeight}px`);
		};

		input.focus();
		if (initial === undefined) input.select();
		else input.setSelectionRange(input.value.length, input.value.length);
		grow();

		input.addEventListener('input', () => {
			if (input.hasClass('is-offscreen')) {
				this.scrollRowIntoView(row);
				this.scrollColumnIntoView(column);
				this.refreshWindow();
			}
			grow();
		});
		input.addEventListener('keydown', (event) => this.onEditorKey(event, row, column));
		input.addEventListener('blur', () => { if (this.editor === input) this.commitEdit(); });

		this.noteSuggest = new NoteSuggest(this.host.app, input, grow);

		// A column shown as pills is a column of a few values used over and over,
		// so its editor offers them. Anything else can still be typed.
		if (target && this.state.pills.includes(target.key)) {
			const facts = this.facts(column);
			const options = (facts.options ??= columnOptions(this.fileColumnValues(column)));
			if (options.length > 0) {
				this.suggest = new CellSuggest(
					input,
					options,
					(value) => {
						input.value = value;
						this.commitEdit();
						this.scrollEl.focus();
					},
					initial !== undefined,
				);
			}
		}
	}

	private onEditorKey(event: KeyboardEvent, row: number, column: number): void {
		// The Enter that confirms an IME composition, and the arrows that pick its
		// candidates, belong to the IME, not to the cell.
		if (event.isComposing || event.key === 'Process') return;
		if (this.noteSuggest?.handleKeyDown(event)) return;
		const suggest = this.suggest?.isActive() ? this.suggest : null;
		const plain = !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey;
		const multiline = this.editor?.value.includes('\n') ?? false;
		if (suggest && plain && !multiline && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
			if (suggest.move(event.key === 'ArrowDown' ? 1 : -1)) event.preventDefault();
			return;
		}
		// The first Escape lets go of a suggestion that would replace what was
		// typed; the next one, or the only one when there is none, cancels.
		if (suggest && event.key === 'Escape' && suggest.hasChoice() && suggest.choice() !== this.editor?.value) {
			event.preventDefault();
			event.stopPropagation();
			suggest.clearChoice();
			return;
		}
		if (suggest && this.editor && (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey))) {
			const choice = suggest.choice();
			if (choice !== null) this.editor.value = choice;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			this.cancelEdit();
			this.renderBody();
			this.setActive(row, column, true, true);
			return;
		}
		if (event.key === 'Enter') {
			// Shift+Enter is the textarea's own newline, left alone on purpose. The
			// value is written to the file as a quoted multi-line field — see
			// `needsQuoting` in serialize.ts — and read back as one cell.
			if (event.shiftKey) return;
			event.preventDefault();
			this.commitEdit();
			this.moveActiveRow(row, 1, column);
			return;
		}
		if (event.key === 'Tab') {
			event.preventDefault();
			const next = this.adjacentVisibleColumn(column, event.shiftKey ? -1 : 1);
			this.commitEdit();
			this.moveActiveRow(row, 0, next);
		}
	}

	/** Writes what is in the editor, if there is one, and takes it down. */
	private commitEdit(): void {
		const input = this.editor;
		const target = this.editing;
		this.editor = null;
		this.editing = null;
		this.closeSuggest();
		if (!input || !target) return;

		const value = this.editorValue(target, input);
		input.remove();
		this.writeCell(target.row, target.column, value);
	}

	private editorValue(target: CellRef, input: HTMLTextAreaElement): string {
		if (!this.doc) return input.value;
		return editedText(cellValue(this.doc, target.row, target.column), input.value, this.doc.eol);
	}

	private cancelEdit(): void {
		const input = this.editor;
		this.editor = null;
		this.editing = null;
		this.closeSuggest();
		input?.remove();
	}

	/**
	 * Writes what is in the editor into every cell of the range, the way Ctrl+Enter
	 * does in a spreadsheet, and stays where it is. Without a range it is a commit
	 * that does not move down.
	 */
	/**
	 * Mod+Enter in a cell editor: what was typed goes into every cell of the
	 * range. The view's scope calls this, because Obsidian's hotkeys take
	 * Mod+Enter before a keydown listener on the textarea would ever see it.
	 */
	fillShortcut(): boolean {
		if (!this.editor) return false;
		this.fillFromEditor();
		return true;
	}

	private fillFromEditor(): void {
		const input = this.editor;
		const choice = this.suggest?.isActive() ? this.suggest.choice() : null;
		if (input && choice !== null) input.value = choice;
		const area = this.currentArea();
		if (!input || !this.editing || !area || cellCount(area) <= 1) {
			this.commitEdit();
			this.scrollEl.focus();
			return;
		}
		const value = this.editorValue(this.editing, input);
		this.editor = null;
		this.editing = null;
		this.closeSuggest();
		input.remove();
		this.writeCells(this.areaWrites(area, value));
		this.scrollEl.focus();
	}

	private writeCell(row: number, column: number, value: string): void {
		if (this.host.readOnly || !this.doc) return;
		const changed = setCell(this.doc, row, column, value);
		if (changed) this.documentChanged();
		// Re-rendering either way: even an unchanged cell has an editor in it that
		// has to go back to being text. A changed one may also have moved, if the
		// sort is on the column it is in.
		this.renderRows();
		if (this.active) this.cellEl(this.active.row, this.active.column)?.addClass('is-active');
	}

	// ----------------------------------------------------------------- menus

	private columnMenu(event: MouseEvent, column: Column): void {
		const guarded = this.guardMenu();
		const menu = new Menu();
		const sort = this.state.sort;
		const rank = sortRank(sort, column.index);
		const only = sort.length === 1 && rank !== null;

		menu.addItem((item) =>
			item
				.setTitle(t('sortAscending'))
				.setIcon(ICONS.arrowUp)
				.setChecked(only && rank !== null && !rank.descending)
				.onClick(guarded(() => this.applySort([{ column: column.index, descending: false }]))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('sortDescending'))
				.setIcon(ICONS.arrowDown)
				.setChecked(only && rank !== null && rank.descending)
				.onClick(guarded(() => this.applySort([{ column: column.index, descending: true }]))),
		);

		// The Shift-click equivalents, spelled out — the gesture is not discoverable
		// and on a phone it does not exist at all. Only offered once there is a sort
		// for this column to come after.
		if (sort.length > 0 && (!rank || rank.position > 0 || sort.length > 1)) {
			menu.addItem((item) =>
				item
					.setTitle(t('thenSortAsc'))
					.setIcon(ICONS.subSort)
					.setChecked(rank !== null && rank.position > 0 && !rank.descending)
					.onClick(guarded(() => this.applySort(addToSort(sort, column.index, false)))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('thenSortDesc'))
					.setIcon(ICONS.subSort)
					.setChecked(rank !== null && rank.position > 0 && rank.descending)
					.onClick(guarded(() => this.applySort(addToSort(sort, column.index, true)))),
			);
		}
		if (rank && sort.length > 1) {
			menu.addItem((item) =>
				item
					.setTitle(t('removeFromSort'))
					.setIcon(ICONS.minus)
					.onClick(guarded(() => this.applySort(sort.filter((entry) => entry.column !== column.index)))),
			);
		}
		if (sort.length > 0) {
			menu.addItem((item) => item.setTitle(t('clearSort')).setIcon(ICONS.close).onClick(guarded(() => this.applySort([]))));
		}

		// Flat rather than a submenu: `setSubmenu` is newer than this plugin's
		// minimum Obsidian version, and five items is not a menu worth nesting.
		menu.addSeparator();
		menu.addItem((item) => item.setTitle(t('sortColumnAs')).setIcon(ICONS.type).setDisabled(true));
		for (const type of COLUMN_TYPES) {
			menu.addItem((item) =>
				item
					.setTitle(type === 'auto' ? `${t('typeAuto')} (${columnTypeLabel(column.type)})` : columnTypeLabel(type))
					.setChecked(type === 'auto' ? !column.overridden : column.overridden && column.type === type)
					.onClick(guarded(() => this.setColumnType(column, type))),
			);
		}

		menu.addSeparator();
		const visibleIndex = this.visibleColumns().findIndex((candidate) => candidate.index === column.index);
		menu.addItem((item) =>
			item
				.setTitle(visibleIndex >= 0 && this.state.pinned > visibleIndex ? t('unpinFromHere') : t('pinUpToHere'))
				.setIcon(ICONS.pin)
				.onClick(guarded(() => {
					const pos = visibleIndex >= 0 ? visibleIndex : column.index;
					this.state.pinned = this.state.pinned > pos ? pos : pos + 1;
					this.saveViewState();
					this.render();
				})),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('displayAsPills'))
				.setIcon(ICONS.pill)
				.setChecked(this.state.pills.includes(column.key) && !this.state.fieldFormats[column.key])
				.onClick(guarded(() => this.togglePillColumn(column.key))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('groupByColumn'))
				.setIcon(ICONS.group)
				.setChecked(this.state.groupBy === column.key)
				.onClick(guarded(() => this.setGroupBy(this.state.groupBy === column.key ? null : column.key))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('conditionalRules'))
				.setIcon(ICONS.palette)
				.onClick(guarded(() => this.openConditionalRules())),
		);

		const currentFormat = this.state.fieldFormats[column.key];
		menu.addSeparator();
		menu.addItem((item) => item.setTitle(t('fieldDisplayMenu')).setIcon(ICONS.star).setDisabled(true));
		menu.addItem((item) =>
			item
				.setTitle(t('formatPlain'))
				.setChecked(!currentFormat)
				.onClick(guarded(() => this.setFieldFormat(column.key, null))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('formatMultiSelect'))
				.setChecked(currentFormat?.kind === 'multiSelect')
				.onClick(guarded(() => this.setFieldFormat(column.key, { kind: 'multiSelect' }))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('formatRating'))
				.setChecked(currentFormat?.kind === 'rating')
				.onClick(guarded(() => this.setFieldFormat(column.key, { kind: 'rating' }))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('formatProgress'))
				.setChecked(currentFormat?.kind === 'progress')
				.onClick(guarded(() => this.setFieldFormat(column.key, { kind: 'progress' }))),
		);
		menu.addItem((item) =>
			item
				.setTitle(
					currentFormat?.kind === 'currency'
						? `${t('formatCurrency')} (${currentFormat.symbol ?? '$'})`
						: t('formatCurrency'),
				)
				.setChecked(currentFormat?.kind === 'currency')
				.onClick(guarded(() => void this.promptCurrencyFormat(column.key))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('formatPercent'))
				.setChecked(currentFormat?.kind === 'percent')
				.onClick(guarded(() => this.setFieldFormat(column.key, { kind: 'percent' }))),
		);

		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(t('hideColumn'))
				.setIcon(ICONS.eyeOff)
				.onClick(guarded(() => this.toggleHiddenColumn(column.key))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('autoFitWidth'))
				.setIcon(ICONS.fitWidth)
				.onClick(guarded(() => this.autoFitColumn(column))),
		);
		if (this.state.widths[column.key] !== undefined || this.sessionWidths.has(column.key)) {
			menu.addItem((item) =>
				item
					.setTitle(t('resetWidth'))
					.setIcon(ICONS.reset)
					.onClick(guarded(() => {
						this.sessionWidths.delete(column.key);
						if (this.state.widths[column.key] !== undefined) {
							delete this.state.widths[column.key];
							this.saveViewState();
						}
						this.render();
					})),
			);
		}

		// A derived column is view state, so its items are here whether or not the
		// file can be written — and none of the ones below, which all change the
		// file, apply to a column the file does not have.
		if (column.computed) {
			menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle(t('editFormula'))
					.setIcon(ICONS.formula)
					.onClick(guarded(() => void this.editDerivedColumn(column))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('removeDerived'))
					.setIcon(ICONS.trash)
					.setWarning(true)
					.onClick(guarded(() => this.removeDerivedColumn(column))),
			);
			menu.showAtMouseEvent(event);
			return;
		}

		if (!this.host.readOnly) {
			menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle(t('findAndReplace'))
					.setIcon(ICONS.search)
					.onClick(guarded(() => {
						this.active = { row: this.active?.row ?? this.visibleRowOrder()[0] ?? 1, column: column.index };
						void this.openFindReplace();
					})),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('trimColumn'))
					.setIcon(ICONS.reset)
					.onClick(guarded(() => this.trimColumn(column))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('removeDuplicates'))
					.setIcon(ICONS.filter)
					.onClick(guarded(() => void this.openDedupe(column.index))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('renameColumnMenu'))
					.setIcon(ICONS.edit)
					.onClick(guarded(() => void this.renameColumn(column))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('insertColLeft'))
					.setIcon(ICONS.colLeft)
					.onClick(guarded(() => void this.insertColumnAt(column.index))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('insertColRight'))
					.setIcon(ICONS.colRight)
					.onClick(guarded(() => void this.insertColumnAt(column.index + 1))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('moveColLeft'))
					.setIcon(ICONS.chevronLeft)
					.setDisabled(column.index === 0)
					.onClick(guarded(() => this.moveColumnTo(column.index, column.index - 1))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('moveColRight'))
					.setIcon(ICONS.chevronRight)
					// The last column the *file* has. The derived ones sit after it and
					// are not somewhere a file column can be moved to.
					.setDisabled(column.index >= this.fileColumns() - 1)
					.onClick(guarded(() => this.moveColumnTo(column.index, column.index + 1))),
			);
			menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle(t('deleteColumnMenu'))
					.setIcon(ICONS.trash)
					.setWarning(true)
					.onClick(guarded(() => void this.deleteColumn(column))),
			);
		}

		menu.showAtMouseEvent(event);
	}

	/** Inline tag-toggle popover anchored directly below a multi-select table cell. */
	private openMultiSelectCellMenu(cell: HTMLElement, row: number, column: Column): void {
		const doc = this.doc;
		if (!doc || this.host.readOnly) return;
		const valid = this.writeGuard();
		const current = cellValue(doc, row, column.index);
		const selected = parseMultiSelect(current);
		const selectedLower = new Set(selected.map((item) => item.toLowerCase()));
		const options = this.multiSelectOptionsForColumnKey(column.key);
		const merged = [...options];
		for (const tag of selected) {
			if (!merged.some((item) => item.toLowerCase() === tag.toLowerCase())) merged.push(tag);
		}

		const menu = new Menu();
		if (merged.length > 0) {
			for (const option of merged.slice(0, 28)) {
				menu.addItem((item) =>
					item
						.setTitle(option)
						.setChecked(selectedLower.has(option.toLowerCase()))
						.onClick(() => {
							if (!valid()) return;
							const next = toggleMultiSelectValue(current, option);
							this.writeCell(row, column.index, next);
						}),
				);
			}
			menu.addSeparator();
		}

		menu.addItem((item) =>
			item
				.setTitle(t('addTag'))
				.setIcon(ICONS.plus)
				.onClick(() => {
					if (!valid()) return;
					void prompt(this.host.app, {
						title: t('addTag'),
						label: columnLabel(column),
						cta: t('addCta'),
					}).then((tag) => {
						if (!tag || !tag.trim() || !valid()) return;
						const next = toggleMultiSelectValue(current, tag.trim());
						this.writeCell(row, column.index, next);
					});
				}),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('editRawText'))
				.setIcon(ICONS.edit)
				.onClick(() => { if (valid()) this.beginEdit(row, column.index, undefined, true); }),
		);

		const rect = cell.getBoundingClientRect();
		menu.showAtPosition({ x: rect.left, y: rect.bottom + 2 });
	}

	private rowMenu(event: MouseEvent, rowIndex: number, ref?: CellRef | null): void {
		const guarded = this.guardMenu();
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle(t('inspectRow'))
				.setIcon(ICONS.inspect)
				.onClick(guarded(() => this.inspectRow(rowIndex))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('createNoteFromRow'))
				.setIcon(ICONS.note)
				.onClick(guarded(() => this.openCreateNoteFromRow(rowIndex))),
		);

		// Quick cell-value filter & tag colour pinning when right-clicking a cell.
		if (ref) {
			const column = this.model.columns.find((candidate) => candidate.index === ref.column);
			if (column) {
				const format = this.state.fieldFormats[column.key];
				const rawText = this.model.values.text(rowIndex, column).trim();
				menu.addSeparator();
				menu.addItem((item) =>
					item
						.setTitle(t('filterByValue'))
						.setIcon(ICONS.filter)
						.onClick(guarded(() => this.filterByCellValue(column, rawText, false))),
				);
				menu.addItem((item) =>
					item
						.setTitle(t('excludeValue'))
						.setIcon(ICONS.eyeOff)
						.onClick(guarded(() => this.filterByCellValue(column, rawText, true))),
				);

				const targetTag =
					format?.kind === 'multiSelect'
						? parseMultiSelect(rawText)[0] ?? ''
						: this.state.pills.includes(column.key)
							? rawText
							: '';
				if (targetTag) {
					const colColors = this.state.optionColors[column.key];
					const curTone = resolveOptionTone(targetTag, colColors);
					const isPinned = colColors !== undefined && targetTag.toLowerCase() in colColors;
					menu.addItem((item) =>
						item
							.setTitle(`${t('pinOptionColor')}: ${targetTag}`)
							.setIcon(ICONS.palette)
							.onClick(guarded(() => this.pinOptionColor(column.key, targetTag, (curTone + 1) % PILL_TONES))),
					);
					if (isPinned) {
						menu.addItem((item) =>
							item
								.setTitle(`${t('resetOptionColor')}: ${targetTag}`)
								.setIcon(ICONS.reset)
								.onClick(guarded(() => this.pinOptionColor(column.key, targetTag, null))),
						);
					}
				}
			}
		}

		if (this.host.readOnly) {
			menu.showAtMouseEvent(event);
			return;
		}

		menu.addSeparator();
		const rows = this.selection.size > 1 && this.selection.has(rowIndex) ? this.selectedRows() : [rowIndex];
		const area = this.rangeEnd ? this.currentArea() : null;
		const bulkRows =
			rows.length > 1
				? rows
				: area && area.rows.length > 1 && area.rows.includes(rowIndex)
					? area.rows
					: [];
		if (bulkRows.length > 1) {
			menu.addItem((item) =>
				item
					.setTitle(`${t('bulkEditRows')} (${bulkRows.length})`)
					.setIcon(ICONS.edit)
					.onClick(guarded(() => void this.openBulkEdit(bulkRows, ref?.column ?? this.active?.column ?? null))),
			);
			menu.addSeparator();
		}

		if (this.state.sort.length > 0 || isFiltering(this.state)) {
			// "Above" and "below" mean above and below *in the file*, which with a
			// sort or a filter on is not what the screen is showing.
			menu.addItem((item) => item.setTitle(t('aboveBelowInFile')).setDisabled(true));
		}

		menu.addItem((item) =>
			item
				.setTitle(t('insertRowAbove'))
				.setIcon(ICONS.rowAbove)
				.onClick(guarded(() => this.insertRowAt(rowIndex))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('insertRowBelow'))
				.setIcon(ICONS.rowBelow)
				.onClick(guarded(() => this.insertRowAt(rowIndex + 1))),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('duplicateRow'))
				.setIcon(ICONS.copy)
				.onClick(guarded(() => {
					if (!this.doc || duplicateRow(this.doc, rowIndex) === null) return;
					this.documentChanged();
					this.render();
				})),
		);
		menu.addSeparator();
		menu.addItem((item) =>
			item
				.setTitle(formatDeleteRowsTitle(rows.length))
				.setIcon(ICONS.trash)
				.setWarning(true)
				.onClick(guarded(() => void this.deleteRows(rows))),
		);

		menu.showAtMouseEvent(event);
	}

	// ------------------------------------------------------------ operations

	/**
	 * The one place a sort reaches the file, and only because it was asked to.
	 *
	 * Filters are not applied — see `sortedOrder`. The sort is cleared afterwards,
	 * because the file is now in that order and a view sort on top of it would
	 * show the same thing while making the row numbers disagree with the screen
	 * again for no reason.
	 */
	private async writeSortToFile(): Promise<void> {
		const doc = this.doc;
		const description = this.describeSort();
		if (this.host.readOnly || !doc || !description) return;

		const order = sortedOrder(doc, this.state);

		if (this.host.settings.confirmDestructive) {
			const current = this.writeGuard();
			const hidden = this.model.total - this.model.visible.length;
			const ok = await confirm(this.host.app, {
				title: t('writeSortTitle'),
				message: formatWriteSortMessage(this.model.total, description, hidden),
				cta: t('writeSortCta'),
			});
			if (!ok || !current()) return;
		}

		if (!reorderRows(doc, order)) {
			new Notice(t('alreadyInOrderNotice'));
			this.applySort([]);
			return;
		}

		// Every row index just moved, so nothing that referred to one still means
		// what it did.
		this.active = null;
		this.rangeEnd = null;
		this.inspectedRow = null;
		this.selection.clear();
		this.anchor = null;

		this.documentChanged();
		this.applySort([]);
		new Notice(formatRowsWrittenNotice(description));
	}

	/** Every edit to the document goes through here, so the model knows to start over. */
	private documentChanged(rename?: ColumnRename): void {
		this.docVersion++;
		this.host.onDocumentChange(rename);
	}

	private applySort(sort: SortState[]): void {
		this.state.sort = sort;
		this.saveViewState();
		this.render();
	}

	private setColumnType(column: Column, type: ColumnType): void {
		if (type === 'auto') delete this.state.types[column.key];
		else this.state.types[column.key] = type;
		this.saveViewState();
		this.render();
	}

	private insertRowAt(index: number): void {
		if (this.host.readOnly || !this.doc) return;
		const at = insertRow(this.doc, index);
		this.documentChanged();
		this.render();
		this.beginEdit(at, 0);
	}

	private addRowAtEnd(): void {
		if (!this.doc) return;
		this.insertRowAt(this.doc.rows.length);
	}

	/** Opens the vertical card form to add a new row directly into the CSV. */
	private async openCreateRowModal(initial?: Record<number, string>): Promise<void> {
		const doc = this.doc;
		if (this.host.readOnly || !doc) return;
		if (!doc.rows.length) return this.startTable();
		const editable = this.model.columns.filter((column) => !column.computed);
		if (editable.length === 0) {
			this.addRowAtEnd();
			return;
		}

		const pillKeys = new Set(this.state.pills);
		const optionsByKey: Record<string, string[]> = {};
		const multiSelectOptionsByKey: Record<string, string[]> = {};
		for (const column of editable) {
			if (this.state.fieldFormats[column.key]?.kind === 'multiSelect') {
				multiSelectOptionsByKey[column.key] = this.multiSelectOptionsForColumnKey(column.key);
			} else if (pillKeys.has(column.key)) {
				optionsByKey[column.key] = this.optionsForColumnKey(column.key);
			}
		}

		// Appending doesn't reuse row numbers. A new row elsewhere is safe, but
		// a changed header would send the submitted values to different fields.
		const path = this.host.sourcePath;
		const current = () => {
			if (this.doc && !this.host.readOnly && this.host.sourcePath === path &&
				sameColumns(editable, this.model.columns.filter(col => !col.computed))) return true;
			new Notice(t('staleWrite'));
			return false;
		};
		const values = await promptCreateRow(this.host.app, {
			canSubmit: current,
			columns: this.model.columns,
			pillKeys,
			optionsByKey,
			multiSelectOptionsByKey,
			fieldFormats: this.state.fieldFormats,
			optionColors: this.state.optionColors,
			initial,
		});
		if (!values || !current() || !this.doc) return;

		const at = insertRow(this.doc, this.doc.rows.length);
		for (const [colStr, val] of Object.entries(values)) {
			const colIndex = Number(colStr);
			if (Number.isInteger(colIndex) && val !== '') {
				setCell(this.doc, at, colIndex, val);
			}
		}
		this.documentChanged();
		this.render();

		if (this.isGridMode) {
			this.scrollRowIntoView(at);
			const firstCol = this.visibleColumns()[0];
			if (firstCol) this.setActive(at, firstCol.index);
		} else if (this.showInspector) {
			this.inspectRow(at);
		}
		new Notice(t('rowAddedNotice'));
	}

	/** Persists column filters from the visual Filter Builder into data.json. */
	private setSessionFilter(columnKey: string, expression: string): void {
		if (expression.trim() === '') delete this.state.filters[columnKey];
		else this.state.filters[columnKey] = expression;
		this.saveViewState();
		this.syncHeaderFilterInputs();
		this.gallery.resetPagination();
		this.renderRows();
	}

	private clearSessionFilters(): void {
		this.state.filters = {};
		this.saveViewState();
		this.syncHeaderFilterInputs();
		this.gallery.resetPagination();
		this.renderRows();
	}

	private syncHeaderFilterInputs(): void {
		if (!this.showFilters) return;
		for (const input of Array.from(this.headEl.querySelectorAll<HTMLInputElement>('input.csv-deck-filter'))) {
			const column = this.columnFrom(input);
			if (!column) continue;
			const expected = this.state.filters[column.key] ?? '';
			if (input.value !== expected) {
				input.value = expected;
				this.markFilter(input);
			}
		}
	}

	private async insertColumnAt(index: number): Promise<void> {
		const doc = this.doc;
		if (this.host.readOnly || !doc) return;
		const current = this.writeGuard();
		const name = await prompt(this.host.app, {
			title: t('newColumnTitle'),
			label: t('headerLabel'),
			cta: t('insertCta'),
		});
		if (name === null || !current()) return;
		insertColumn(doc, index, name);
		// A sort names a column by its position, and everything from here rightwards
		// just moved one along.
		this.state.sort = remapSort(this.state.sort, afterInsert(index));
		this.documentChanged();
		this.saveViewState();
		this.render();
	}

	private async addColumnAtEnd(): Promise<void> {
		if (!this.doc) return;
		await this.insertColumnAt(columnCount(this.doc));
	}

	private moveColumnTo(from: number, to: number): void {
		if (this.host.readOnly || !this.doc || !moveColumn(this.doc, from, to)) return;
		this.state.sort = remapSort(this.state.sort, afterMove(from, to));
		this.documentChanged();
		this.saveViewState();
		this.render();
	}

	private fileColumns(): number {
		return this.doc ? columnCount(this.doc) : 0;
	}

	// ------------------------------------------------------- derived columns

	private formulaGuard(): (label: string, formula: string, current: string) => boolean {
		const path = this.host.sourcePath;
		const columns = this.model.columns;
		return (label, formula, current) => {
			if (!this.doc || path !== this.host.sourcePath) {
				new Notice(t('staleWrite'));
				return false;
			}
			if (sameFormulaTargets(formula, columns, this.model.columns)) return true;
			this.host.keepDraft(label, formula, current);
			return false;
		};
	}

	/**
	 * A column the view computes and the file never hears about.
	 *
	 * Everything about it lives in the view state beside the sort and the filters
	 * — the formula included — so the CSV keeps exactly the columns it had, and
	 * another tool reading the same file sees no trace of this. That is the whole
	 * argument for having them.
	 */
	private async addDerivedColumn(): Promise<void> {
		const valid = this.formulaGuard();
		const draft = await formulaPrompt(this.host.app, {
			title: t('newDerivedTitle'),
			name: '',
			formula: '',
			cta: t('addCta'),
			columns: this.referenceableColumns(),
		});
		if (!draft || !valid(draft.name || t('computedDefaultName'), draft.formula, '')) return;

		this.state.derived.push({
			id: this.newDerivedId(),
			name: draft.name.trim() || t('computedDefaultName'),
			formula: draft.formula,
		});
		this.saveViewState();
		this.render();
	}

	private async editDerivedColumn(column: Column): Promise<void> {
		const computed = column.computed;
		const derived = computed ? this.state.derived.find((entry) => entry.id === computed.id) : undefined;
		if (!derived) return;

		const valid = this.formulaGuard();
		const { name, formula } = derived;
		const draft = await formulaPrompt(this.host.app, {
			title: t('editDerivedTitle'),
			name: derived.name,
			formula: derived.formula,
			cta: t('save'),
			columns: this.referenceableColumns(),
		});
		if (!draft) return;

		const target = this.state.derived.find(entry => entry.id === derived.id);
		if (!valid(draft.name || name, draft.formula, target?.formula ?? '')) return;
		if (!target || target.name !== name || target.formula !== formula) {
			this.host.keepDraft(draft.name || name, draft.formula, target?.formula ?? '');
			return;
		}
		target.name = draft.name.trim() || name;
		target.formula = draft.formula;
		this.saveViewState();
		this.render();
	}

	private removeDerivedColumn(column: Column): void {
		const computed = column.computed;
		if (!computed) return;
		// No confirmation: nothing in the file changes, and the only loss is a line
		// of formula the dialog would have shown either way.
		this.state.derived = this.state.derived.filter((entry) => entry.id !== computed.id);
		this.state.sort = remapSort(this.state.sort, afterDelete(column.index));
		delete this.state.filters[column.key];
		delete this.state.widths[column.key];
		this.sessionWidths.delete(column.key);
		delete this.state.types[column.key];
		delete this.state.summaries[column.key];
		delete this.state.fieldFormats[column.key];
		delete this.state.optionColors[column.key];
		this.state.conditionalRules = this.state.conditionalRules.filter((rule) => rule.columnKey !== column.key);
		this.state.hidden = this.state.hidden.filter((key) => key !== column.key);
		this.state.pills = this.state.pills.filter((key) => key !== column.key);
		if (this.state.groupBy === column.key) this.state.groupBy = null;
		if (this.state.boardColumn === column.key) this.state.boardColumn = null;
		if (this.state.pinned > column.index) this.state.pinned = column.index;
		this.saveViewState();
		this.render();
	}

	/** The names a formula can use: every named column, the derived ones included. */
	private referenceableColumns(): string[] {
		const names: string[] = [];
		for (const column of this.model.columns) {
			const name = column.name.trim();
			if (name && !names.includes(name)) names.push(name);
		}
		return names;
	}

	private newDerivedId(): string {
		for (;;) {
			const id = Math.random().toString(36).slice(2, 10);
			if (!this.state.derived.some((entry) => entry.id === id)) return id;
		}
	}

	private async renameColumn(column: Column): Promise<void> {
		const doc = this.doc;
		if (!doc || this.host.readOnly) return;
		const current = this.writeGuard();
		const name = await prompt(this.host.app, {
			title: t('renameColumnTitle'),
			label: t('headerLabel'),
			value: column.name,
			cta: t('renameCta'),
		});
		if (name === null || !current() || name === column.name) return;
		const change = planColumnRename(headerValues(doc), column.index, name, this.state);
		if (!change) {
			new Notice(t('ambiguousHeader'));
			return;
		}
		if (!renameColumn(doc, column.index, name)) return;
		moveColumnSettings(this.state, change);
		for (const [from, to] of change.keys) {
			const width = this.sessionWidths.get(from);
			this.sessionWidths.delete(from);
			if (width !== undefined) this.sessionWidths.set(to, width);
		}
		this.chart.resetState(this.state.chart);
		this.documentChanged(change);
		this.saveViewState();
		this.render();
	}

	private async deleteColumn(column: Column): Promise<void> {
		const doc = this.doc;
		if (!doc || this.host.readOnly) return;

		if (this.host.settings.confirmDestructive) {
			const current = this.writeGuard();
			const label = columnLabel(column);
			const ok = await confirm(this.host.app, {
				title: t('deleteColumnMenu'),
				message: formatDeleteColumnMessage(label, doc.rows.length),
				cta: t('deleteCta'),
				destructive: true,
			});
			if (!ok || !current()) return;
		}

		if (!deleteColumn(doc, column.index)) return;
		if (this.state.pinned > column.index) this.state.pinned--;
		// The deleted column drops out of the sort; the ones after it keep their
		// place in the chain at their new index.
		this.state.sort = remapSort(this.state.sort, afterDelete(column.index));
		this.active = null;
		this.rangeEnd = null;
		this.documentChanged();
		this.saveViewState();
		this.render();
	}

	private async deleteRows(rows: number[]): Promise<void> {
		const doc = this.doc;
		if (!doc || this.host.readOnly) return;

		if (this.host.settings.confirmDestructive) {
			const current = this.writeGuard();
			const ok = await confirm(this.host.app, {
				title: formatDeleteRowsTitle(rows.length),
				message: formatDeleteRowsMessage(rows.length),
				cta: t('deleteCta'),
				destructive: true,
			});
			if (!ok || !current()) return;
		}

		if (!deleteRows(doc, rows)) return;
		this.selection.clear();
		this.active = null;
		this.rangeEnd = null;
		this.inspectedRow = null;
		this.anchor = null;
		this.documentChanged();
		this.render();
	}

	// ------------------------------------------------------------- inspector

	private renderInspectorButton(): void {
		this.inspectorBtn.toggleClass('is-active', this.showInspector);
		setTooltip(
			this.inspectorBtn,
			this.showInspector ? t('hideInspector') : t('showInspector'),
		);
	}

	private inspectRow(rowIndex: number | null): void {
		this.commitEdit();
		if (Platform.isMobile) {
			this.mobileSearchOpen = false;
			this.mobileToolsOpen = false;
		}
		if (this.showInspector && this.inspectedRow !== rowIndex) {
			this.inspector.commitPendingEdit();
		}
		this.showInspector = true;
		this.inspectedRow = rowIndex;
		const visible = this.visibleColumns();
		const firstVisible = visible[0];
		if (rowIndex !== null && firstVisible && this.active?.row !== rowIndex) {
			const activeVisible = visible.find((col) => col.index === this.active?.column);
			const column = activeVisible ? activeVisible.index : firstVisible.index;
			if (this.active) this.cellEl(this.active.row, this.active.column)?.removeClass('is-active');
			this.active = { row: rowIndex, column };
			this.rangeEnd = null;
			this.cellEl(rowIndex, column)?.addClass('is-active');
			this.paintRange();
		}
		this.renderInspectorButton();
		this.renderMobileChrome();
		this.renderInspector();
		this.refreshWindow();
		if (this.isBoardMode || this.isGalleryMode || this.inspector.isOverlay) {
			this.inspector.focusPanel();
		} else {
			this.scrollEl.focus({ preventScroll: true });
		}
	}

	private closeInspector(): void {
		if (!this.showInspector) return;
		this.inspector.commitPendingEdit();
		this.showInspector = false;
		this.renderInspectorButton();
		this.renderMobileChrome();
		this.renderInspector();
		this.refreshWindow();
		this.focusActiveSurface();
	}

	private focusInspectedRow(rowIndex: number): void {
		this.inspectedRow = rowIndex;
		if (this.isBoardMode) {
			this.board.scrollCardIntoView(rowIndex);
		} else if (this.isGalleryMode) {
			this.gallery.scrollCardIntoView(rowIndex);
		} else {
			this.scrollRowIntoView(rowIndex);
		}
		const visible = this.visibleColumns();
		const firstVisible = visible[0];
		if (firstVisible) {
			const activeVisible = visible.find((col) => col.index === this.active?.column);
			const column = activeVisible ? activeVisible.index : firstVisible.index;
			if (this.active) this.cellEl(this.active.row, this.active.column)?.removeClass('is-active');
			this.active = { row: rowIndex, column };
			this.rangeEnd = null;
			this.cellEl(rowIndex, column)?.addClass('is-active');
			this.paintRange();
		}
		this.renderInspector();
	}

	private writeCellFromBoard(row: number, column: number, value: string): void {
		if (this.host.readOnly || !this.doc) return;
		const changed = setCell(this.doc, row, column, value);
		if (changed) this.documentChanged();
		this.renderRows(true);
	}

	private writeCellFromInspector(row: number, column: number, value: string): void {
		if (this.host.readOnly || !this.doc) return;
		const changed = setCell(this.doc, row, column, value);
		if (changed) this.documentChanged();
		this.renderRows(true);
		if (this.active) this.cellEl(this.active.row, this.active.column)?.addClass('is-active');
	}

	private inspectorRowOrder(): readonly number[] {
		if (this.isBoardMode) {
			const boardRows = this.board.rowOrder();
			return boardRows.length > 0 ? boardRows : [...this.model.visible];
		}
		return this.visibleRowOrder();
	}

	private renderInspector(keepHidden = false): void {
		const order = this.inspectorRowOrder();
		if (!this.showInspector || this.isChartMode) {
			this.inspector.render(this.doc, this.model, this.state, null, false, order);
			this.syncInspectedHighlight();
			return;
		}
		if (keepHidden && isValidBodyRow(this.doc, this.inspectedRow)) {
			// Keep the card on the row just edited even if a filter now hides it.
		} else {
			this.inspectedRow = resolveInspectedRow(order, this.inspectedRow, this.active?.row ?? null);
		}
		this.inspector.render(this.doc, this.model, this.state, this.inspectedRow, true, order);
		this.syncInspectedHighlight();
	}

	private syncInspectedHighlight(): void {
		const target = this.showInspector && this.inspectedRow !== null ? String(this.inspectedRow) : null;
		for (const row of Array.from(this.bodyEl.querySelectorAll<HTMLElement>('tr.csv-deck-row'))) {
			row.toggleClass('is-inspected', target !== null && row.dataset['row'] === target);
		}
		const activeRow = this.showInspector ? this.inspectedRow : this.active?.row ?? null;
		this.gallery.syncHighlight(activeRow);
		this.board.syncHighlight(activeRow);
	}

	// ------------------------------------------------------- reading views

	private setViewMode(mode: ViewMode): void {
		if (this.state.viewMode === mode) return;
		this.commitPendingEdits();
		this.fieldPicker.close();
		this.filterBuilder.close();
		this.showInspector = false;
		this.state.viewMode = mode;
		this.gallery.resetPagination();
		this.saveViewState();
		this.render();
	}

	private setRowDensity(density: RowDensity): void {
		if (this.state.rowDensity === density) return;
		this.commitEdit();
		this.state.rowDensity = density;
		this.saveViewState();
		this.render();
	}

	private toggleHiddenColumn(key: string): void {
		if (this.state.hidden.includes(key)) {
			this.state.hidden = this.state.hidden.filter((item) => item !== key);
		} else {
			this.state.hidden = [...this.state.hidden, key];
		}
		this.saveViewState();
		this.render();
	}

	private showAllColumns(): void {
		if (this.state.hidden.length === 0) return;
		this.state.hidden = [];
		this.saveViewState();
		this.render();
	}

	private hideAllColumns(): void {
		// Keep the first column visible so the table remains anchored.
		const next = this.model.columns.slice(1).map((column) => column.key);
		this.state.hidden = next;
		this.saveViewState();
		this.render();
	}

	private togglePillColumn(key: string): void {
		if (this.state.pills.includes(key)) {
			this.state.pills = this.state.pills.filter((item) => item !== key);
		} else {
			this.state.pills = [...this.state.pills, key];
			delete this.state.fieldFormats[key];
		}
		this.saveViewState();
		this.render();
	}

	private setFieldFormat(columnKey: string, format: FieldFormat | null): void {
		if (!format) {
			delete this.state.fieldFormats[columnKey];
		} else {
			this.state.fieldFormats[columnKey] = format;
			if (format.kind !== 'multiSelect') {
				this.state.pills = this.state.pills.filter((item) => item !== columnKey);
			}
		}
		this.saveViewState();
		this.render();
	}

	private async promptCurrencyFormat(columnKey: string): Promise<void> {
		const current = this.writeGuard('view');
		const existing = this.state.fieldFormats[columnKey];
		const symbol = await prompt(this.host.app, {
			title: t('currencySymbolTitle'),
			label: t('currencySymbolLabel'),
			value: existing?.kind === 'currency' && existing.symbol ? existing.symbol : '$',
			cta: t('save'),
		});
		if (symbol === null || !current()) return;
		this.setFieldFormat(columnKey, { kind: 'currency', symbol: symbol.trim() || '$' });
	}

	private multiSelectOptionsForColumnKey(columnKey: string): string[] {
		const column = this.model.columns.find((candidate) => candidate.key === columnKey);
		if (!column || column.computed) return [];
		return multiSelectOptions(this.fileColumnValues(column.index));
	}

	private pinOptionColor(columnKey: string, option: string, tone: number | null): void {
		const key = option.trim().toLowerCase();
		if (!key) return;
		if (tone === null) {
			const map = this.state.optionColors[columnKey];
			if (map) {
				delete map[key];
				if (Object.keys(map).length === 0) delete this.state.optionColors[columnKey];
			}
		} else {
			const map = (this.state.optionColors[columnKey] ??= {});
			map[key] = tone;
		}
		this.saveViewState();
		this.render();
	}

	private filterByCellValue(column: Column, rawText: string, exclude: boolean): void {
		const format = this.state.fieldFormats[column.key];
		let expression: string;
		if (rawText === '') {
			expression = exclude ? 'is not empty' : 'is empty';
		} else if (format?.kind === 'multiSelect') {
			const firstTag = parseMultiSelect(rawText)[0] ?? rawText;
			expression = composeFilterExpression(exclude ? 'not_contains' : 'contains', firstTag);
		} else {
			expression = composeFilterExpression(exclude ? 'not_equals' : 'equals', rawText);
		}
		if (expression) this.setSessionFilter(column.key, expression);
	}

	private trimColumn(column: Column): void {
		if (this.host.readOnly || !this.doc || column.computed) return;
		this.commitPendingEdits();
		const writes = planTrimColumn(this.doc, column.index);
		if (writes.length === 0) {
			new Notice(t('trimNothingNotice'));
			return;
		}
		this.writeCells(writes);
		new Notice(formatTrimNotice(writes.length));
	}

	private async openBulkEdit(rows: number[], initialColumnIndex?: number | null): Promise<void> {
		const doc = this.doc;
		if (this.host.readOnly || !doc || rows.length === 0) return;
		this.commitPendingEdits();

		const editable = this.model.columns.filter((col) => !col.computed);
		const pillKeys = new Set(this.state.pills);
		const optionsByKey: Record<string, string[]> = {};
		const multiSelectOptionsByKey: Record<string, string[]> = {};
		for (const column of editable) {
			if (this.state.fieldFormats[column.key]?.kind === 'multiSelect') {
				multiSelectOptionsByKey[column.key] = this.multiSelectOptionsForColumnKey(column.key);
			} else if (pillKeys.has(column.key)) {
				optionsByKey[column.key] = this.optionsForColumnKey(column.key);
			}
		}

		const current = this.writeGuard();
		const result = await promptBulkEdit(this.host.app, {
			columns: this.model.columns,
			rowCount: rows.length,
			initialColumnIndex,
			pillKeys,
			optionsByKey,
			multiSelectOptionsByKey,
			fieldFormats: this.state.fieldFormats,
			optionColors: this.state.optionColors,
		});
		if (!result || !current() || !this.doc) return;
		const writes = planBulkEditColumn(this.doc, rows, result.column.index, result.value);
		if (writes.length === 0) return;
		this.writeCells(writes);
		new Notice(formatBulkEditNotice(writes.length, columnLabel(result.column)));
	}

	private openCreateNoteFromRow(rowIndex: number): void {
		if (!this.doc) return;
		this.commitPendingEdits();
		const current = this.writeGuard();
		openRowToNoteModal(this.host.app, {
			model: this.model,
			rowIndex,
			sourceCsvPath: this.host.sourcePath,
			fieldFormats: this.state.fieldFormats,
			readOnly: this.host.readOnly,
			onLinkBack: this.host.readOnly
				? undefined
				: (colIndex, wikilink) => {
						if (current()) this.writeCell(rowIndex, colIndex, wikilink);
					},
		});
	}

	private filterFromChart(columnKey: string, value: string, isEmpty: boolean): void {
		const format = this.state.fieldFormats[columnKey];
		const expression = isEmpty
			? 'is empty'
			: format?.kind === 'multiSelect'
				? composeFilterExpression('contains', value)
				: composeFilterExpression('equals', value);
		if (!expression) return;
		this.state.filters[columnKey] = expression;
		this.state.viewMode = 'grid';
		this.saveViewState();
		this.syncHeaderFilterInputs();
		this.gallery.resetPagination();
		this.render();
	}

	private setGroupBy(key: string | null): void {
		if (this.state.groupBy === key) return;
		this.state.groupBy = key;
		this.collapsedGroups.clear();
		this.gallery.resetPagination();
		this.saveViewState();
		this.render();
	}

	private toggleGroup(groupKey: string): void {
		if (this.collapsedGroups.has(groupKey)) this.collapsedGroups.delete(groupKey);
		else this.collapsedGroups.add(groupKey);
		this.rebuildDisplay();
		if (this.state.viewMode === 'gallery') {
			this.gallery.render(
				this.model,
				this.state,
				this.collapsedGroups,
				this.showInspector ? this.inspectedRow : this.active?.row ?? null,
				true,
			);
		} else {
			this.renderBody();
		}
		if (this.showInspector) this.renderInspector();
	}

	private viewMenu(event: MouseEvent): void {
		const menu = new Menu();
		for (const mode of Object.keys(VIEW_OPTIONS) as ViewMode[]) {
			const { icon, label } = VIEW_OPTIONS[mode];
			menu.addItem(item => item.setTitle(t(label)).setIcon(icon)
				.setChecked(this.state.viewMode === mode).onClick(() => this.setMode(mode)));
		}
		menu.showAtMouseEvent(event);
	}

	private moreMenu(event: MouseEvent): void {
		const menu = new Menu();
		if (this.isGridMode) {
			menu.addItem(item => item.setTitle(t('rowHeight')).setIcon(ICONS.density)
				.onClick(() => this.densityMenu(event)));
			menu.addItem(item => item.setTitle(t('summaryToggle')).setIcon(ICONS.sigma).setChecked(this.showSummary)
				.onClick(() => this.summaryBtn.click()));
		}
		menu.addItem(item => item.setTitle(t('conditionalRules')).setIcon(ICONS.palette)
			.onClick(() => this.openConditionalRules()));
		menu.addItem(item => item.setTitle(t('addDerived')).setIcon(ICONS.formula)
			.onClick(() => void this.addDerivedColumn()));
		if (!this.host.readOnly) {
			menu.addSeparator();
			menu.addItem(item => item.setTitle(t('addColumn')).setIcon(ICONS.addCol)
				.onClick(() => void this.addColumnAtEnd()));
			if (this.state.sort.length) {
				menu.addItem(item => item.setTitle(t('writeOrder')).setIcon(ICONS.writeSort)
					.onClick(() => void this.writeSortToFile()));
			}
		}
		menu.showAtMouseEvent(event);
	}

	private densityMenu(event: MouseEvent): void {
		const menu = new Menu();
		menu.addItem((item) => item.setTitle(t('rowHeight')).setDisabled(true));
		const densityLabels: Record<RowDensity, string> = {
			compact: t('densityCompact'),
			medium: t('densityMedium'),
			tall: t('densityTall'),
			extra: t('densityExtra'),
		};
		for (const spec of ROW_DENSITIES) {
			menu.addItem((item) =>
				item
					.setTitle(densityLabels[spec.id])
					.setChecked(this.state.rowDensity === spec.id)
					.onClick(() => this.setRowDensity(spec.id)),
			);
		}
		menu.showAtMouseEvent(event);
	}

	private groupMenu(event: MouseEvent): void {
		const guarded = this.guardMenu();
		const menu = new Menu();
		menu.addItem((item) =>
			item
				.setTitle(t('noGrouping'))
				.setChecked(this.state.groupBy === null)
				.onClick(guarded(() => this.setGroupBy(null))),
		);

		if (this.model.columns.length > 0) {
			menu.addSeparator();
			for (const column of this.model.columns) {
				menu.addItem((item) =>
					item
						.setTitle(columnLabel(column))
						.setChecked(this.state.groupBy === column.key)
						.onClick(guarded(() => this.setGroupBy(column.key))),
				);
			}
		}

		if (this.groupColumn) {
			const grouped = buildGroups(this.model, this.groupColumn.key);
			if (grouped && grouped.groups.length > 0) {
				menu.addSeparator();
				menu.addItem((item) =>
					item
						.setTitle(t('collapseAllGroups'))
						.setIcon(ICONS.collapse)
						.onClick(guarded(() => {
							for (const group of grouped.groups) this.collapsedGroups.add(group.key);
							this.rebuildDisplay();
							this.render();
						})),
				);
				menu.addItem((item) =>
					item
						.setTitle(t('expandAllGroups'))
						.setIcon(ICONS.expand)
						.onClick(guarded(() => {
							this.collapsedGroups.clear();
							this.rebuildDisplay();
							this.render();
						})),
				);
			}
		}

		menu.showAtMouseEvent(event);
	}

	private sortMenu(event: MouseEvent): void {
		const guarded = this.guardMenu();
		const menu = new Menu();

		if (this.state.sort.length > 0) {
			for (const entry of this.state.sort) {
				const column = this.model.columns.find((candidate) => candidate.index === entry.column);
				if (!column) continue;
				const label = columnLabel(column);
				menu.addItem((item) =>
					item
						.setTitle(`${label} (${entry.descending ? '↓' : '↑'})`)
						.setIcon(entry.descending ? ICONS.arrowDown : ICONS.arrowUp)
						.onClick(guarded(() =>
							this.applySort(
								this.state.sort.map((s) =>
									s.column === entry.column ? { ...s, descending: !s.descending } : s,
								),
							)),
						),
				);
			}
			menu.addSeparator();
			if (!this.host.readOnly) {
				menu.addItem((item) =>
					item
						.setTitle(t('writeOrder'))
						.setIcon(ICONS.writeSort)
						.onClick(guarded(() => void this.writeSortToFile())),
				);
			}
			menu.addItem((item) =>
				item
					.setTitle(t('clearSort'))
					.setIcon(ICONS.close)
					.onClick(guarded(() => this.applySort([]))),
			);
			menu.addSeparator();
		}

		menu.addItem((item) => item.setTitle(t('sortByColumn')).setDisabled(true));
		for (const column of this.model.columns) {
			menu.addItem((item) =>
				item
					.setTitle(columnLabel(column))
					.onClick(guarded(() => this.applySort(nextSort(this.state.sort, column.index, this.state.sort.length > 0)))),
			);
		}

		menu.showAtMouseEvent(event);
	}

	/** What an empty file gets instead of a table with nothing in it. */
	private async startTable(): Promise<void> {
		const doc = this.doc;
		if (this.host.readOnly || !doc) return;

		const current = this.writeGuard();
		const header = await prompt(this.host.app, {
			title: t('startTableTitle'),
			label: t('startTableLabel'),
			value: 'name, value',
			cta: t('create'),
		});
		if (header === null || !current()) return;

		const names = header.split(',').map((name) => name.trim());
		insertRow(doc, 0, emptyRow(doc, names.length));
		names.forEach((name, index) => setCell(doc, 0, index, name));
		insertRow(doc, 1, emptyRow(doc, names.length));

		this.documentChanged();
		this.render();
	}
}

/** Something the user is typing into, whose keystrokes are not the grid's business. */
function isTextInput(target: EventTarget | null): boolean {
	const el = asElement(target);
	if (!el) return false;
	return el.instanceOf(HTMLInputElement) || el.instanceOf(HTMLTextAreaElement) || el.isContentEditable;
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

function formatStatNumber(value: number): string {
	return Number.isInteger(value) ? value.toLocaleString() : value.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function describeDelimiter(delimiter: string): string {
	switch (delimiter) {
		case ',':
			return t('delimComma');
		case ';':
			return t('delimSemicolon');
		case '\t':
			return t('delimTab');
		case '|':
			return t('delimPipe');
		default:
			return `“${delimiter}”`;
	}
}

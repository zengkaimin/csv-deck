import type { App, Component } from 'obsidian';
import { Menu, Notice, Platform, setIcon, setTooltip } from 'obsidian';

import type { CsvDocument } from '../csv/document.ts';
import { parseBoolean } from '../csv/types.ts';
import { formatEmptyFieldsToggle, formatRowNumber, t } from '../i18n.ts';
import { isUrl } from './fields.ts';
import type { RowCardField } from './inspectorModel.ts';
import {
	buildRowCard,
	filterRowCardFields,
	formatRowCardText,
	inspectorPosition,
	isValidBodyRow,
	primaryRowTitle,
	toggleBooleanText,
} from './inspectorModel.ts';
import { extractLinks, pillTone, shortenUrl, splitHighlight } from './viewHelpers.ts';
import type { TableModel, ViewState } from './viewModel.ts';

/**
 * The row card inspector: docked on wide desktop panes, overlay drawer on
 * narrow splits, expandable centre card on desktop, and native bottom sheet
 * with left/right swipe navigation on phones.
 */

const DEFAULT_WIDTH = 360;
const MIN_WIDTH = 280;
const MAX_WIDTH = 660;
/** Minimum horizontal room reserved for the table when the inspector is docked. */
const MIN_TABLE_WIDTH = 280;
/** Below this container width the inspector floats over the table instead of squeezing it. */
const OVERLAY_BREAKPOINT = 700;
const RESIZE_SLOP = 4;

export interface InspectorHost {
	readonly app: App;
	readonly component: Component;
	readonly readOnly: boolean;
	/** Vault path of the open CSV, used to resolve relative `[[wikilinks]]`. */
	readonly sourcePath: string;
	/** Distinct non-empty values currently present in a column, for pill selection. */
	getColumnOptions(columnKey: string): string[];
	/** User navigated to another row from the card footer or swipe gesture. */
	onSelectRow(row: number): void;
	/** User edited an editable field inside the card. */
	onEditCell(row: number, column: number, value: string): void;
	/** User closed the inspector via button, backdrop, swipe-down, or Escape. */
	onClose(): void;
	/** Inspector width or docked layout changed, so the table can refresh its viewport. */
	onLayoutChange(): void;
}

interface FieldNode {
	columnIndex: number;
	name: string;
	type: RowCardField['type'];
	formula: string | null;
	computed: boolean;
	editable: boolean;
	hiddenInTable: boolean;
	asPill: boolean;
	pureLink: boolean;
	editingUrl: boolean;
	editingPill: boolean;
	originalValue: string;
	currentValue: string;
	cardEl: HTMLElement;
	copyBtnEl: HTMLElement | null;
	pillPreviewEl: HTMLElement | null;
	checkboxEl: HTMLInputElement | null;
	inputEl: HTMLTextAreaElement | null;
	valueEl: HTMLElement | null;
	errorEl: HTMLElement | null;
	linksEl: HTMLElement;
}

export class RowInspector {
	private readonly workspaceEl: HTMLElement;
	private readonly host: InspectorHost;

	private backdropEl!: HTMLElement;
	private panelEl!: HTMLElement;
	private sheetHandleEl!: HTMLElement;
	private resizeEl!: HTMLElement;
	private titleEl!: HTMLElement;
	private subtitleEl!: HTMLElement;
	private moreBtn!: HTMLButtonElement;
	private toolsEl!: HTMLElement;
	private fieldSearchEl!: HTMLInputElement;
	private contentEl!: HTMLElement;
	private footerEl!: HTMLElement;
	private prevBtn!: HTMLButtonElement;
	private nextBtn!: HTMLButtonElement;
	private footerPosEl!: HTMLElement;

	private doc: CsvDocument | null = null;
	private model: TableModel | null = null;
	private state: ViewState | null = null;
	private row: number | null = null;
	private open = false;
	private overlay = false;
	private expanded = false;
	private width = DEFAULT_WIDTH;

	private showFieldSearch = false;
	private fieldQuery = '';
	/** Empty fields stay tucked into a clean collapsible disclosure by default. */
	private hideEmpty = true;
	private readonly editingUrlKeys = new Set<string>();
	private readonly editingPillKeys = new Set<string>();
	private pendingSlide: 'prev' | 'next' | null = null;

	private renderedRow: number | null = null;
	private renderedKeys: string[] = [];
	private renderedSearch = '';
	private renderedFields: RowCardField[] = [];
	private readonly fieldNodes = new Map<string, FieldNode>();
	private readonly copyTimers = new Map<HTMLElement, number>();

	constructor(workspaceEl: HTMLElement, host: InspectorHost) {
		this.workspaceEl = workspaceEl;
		this.host = host;
		this.buildChrome();
	}

	get isOpen(): boolean {
		return this.open;
	}

	get currentRow(): number | null {
		return this.row;
	}

	get isOverlay(): boolean {
		return this.overlay;
	}

	/** Commits any dirty field textarea before switching rows, closing, or leaving the table. */
	commitPendingEdit(): void {
		for (const node of this.fieldNodes.values()) {
			this.commitField(node);
		}
	}

	render(doc: CsvDocument | null, model: TableModel, state: ViewState, row: number | null, open: boolean): void {
		this.doc = doc;
		this.model = model;
		this.state = state;
		this.row = row;
		this.open = open;

		if (!open) {
			this.expanded = false;
			this.showFieldSearch = false;
			this.fieldQuery = '';
			this.fieldSearchEl.value = '';
			this.editingUrlKeys.clear();
			this.editingPillKeys.clear();
		}

		this.workspaceEl.toggleClass('has-inspector', open);
		this.panelEl.toggleClass('is-hidden', !open);
		this.panelEl.setCssProps({ '--csv-deck-sheet-drag': '0px' });
		this.updateLayout();

		if (!open) {
			this.renderedRow = null;
			this.renderedKeys = [];
			this.renderedFields = [];
			this.fieldNodes.clear();
			this.contentEl.empty();
			return;
		}

		const validRow = isValidBodyRow(doc, row) ? row : null;
		const rowChanged = this.renderedRow !== validRow;
		if (rowChanged) {
			this.editingUrlKeys.clear();
			this.editingPillKeys.clear();
		}

		const pos = inspectorPosition(model.visible, validRow);
		const hiddenSet = new Set(state.hidden);
		const pillSet = new Set(state.pills);
		const allFields = validRow !== null ? buildRowCard(model, validRow, hiddenSet, pillSet) : [];
		this.renderedFields = allFields;

		this.renderHeaderAndFooter(validRow, allFields, pos);
		this.toolsEl.toggleClass('is-hidden', !this.showFieldSearch || validRow === null || model.columns.length === 0);

		if (validRow === null || model.columns.length === 0) {
			this.renderedRow = null;
			this.renderedKeys = [];
			this.fieldNodes.clear();
			this.contentEl.empty();
			const empty = this.contentEl.createDiv({ cls: 'csv-deck-inspector-empty' });
			empty.setText(model.columns.length === 0 ? t('noColumnsYet') : t('selectRowPrompt'));
			return;
		}

		const hasAnyNonEmpty = allFields.some((field) => field.value.trim() !== '' || field.error !== null);
		const effectiveHideEmpty = this.hideEmpty && hasAnyNonEmpty && this.fieldQuery.trim() === '';
		const filtered = filterRowCardFields(allFields, this.fieldQuery, effectiveHideEmpty);
		const searchQuery = state.search.trim();

		if (this.canUpdateInPlace(validRow, filtered.visible, searchQuery)) {
			this.updateFieldsInPlace(filtered.visible, searchQuery);
			this.syncHiddenEmptyFooter(filtered.hiddenEmptyCount, hasAnyNonEmpty);
			return;
		}

		this.rebuildFields(validRow, filtered.visible, filtered.hiddenEmptyCount, hasAnyNonEmpty, searchQuery);
		if (rowChanged) {
			this.contentEl.scrollTop = 0;
			this.playSlideAnimation();
		}
	}

	onResize(): void {
		if (!this.open) return;
		this.updateLayout();
		this.autoSizeAll();
	}

	destroy(): void {
		for (const timer of this.copyTimers.values()) window.clearTimeout(timer);
		this.copyTimers.clear();
		this.fieldNodes.clear();
		this.backdropEl.remove();
		this.panelEl.remove();
	}

	// ---------------------------------------------------------------- chrome

	private buildChrome(): void {
		const component = this.host.component;

		this.backdropEl = this.workspaceEl.createDiv({ cls: 'csv-deck-inspector-backdrop is-hidden' });
		component.registerDomEvent(this.backdropEl, 'click', () => {
			this.commitPendingEdit();
			if (this.expanded && !this.overlay) {
				this.expanded = false;
				this.updateLayout();
				this.autoSizeAll();
				return;
			}
			this.host.onClose();
		});

		this.panelEl = this.workspaceEl.createEl('aside', {
			cls: 'csv-deck-inspector is-hidden',
			attr: { 'aria-label': 'Row details' },
		});
		this.applyWidth(this.width);

		this.sheetHandleEl = this.panelEl.createDiv({ cls: 'csv-deck-sheet-handle' });
		this.sheetHandleEl.createSpan({ cls: 'csv-deck-sheet-pill' });
		this.delegateSheetSwipe(this.sheetHandleEl);

		this.resizeEl = this.panelEl.createDiv({ cls: 'csv-deck-inspector-resize' });
		component.registerDomEvent(this.resizeEl, 'pointerdown', (event: PointerEvent) => {
			if (this.overlay || this.expanded) return;
			this.startResize(event);
		});
		component.registerDomEvent(this.resizeEl, 'dblclick', () => {
			if (this.overlay || this.expanded) return;
			this.applyWidth(DEFAULT_WIDTH);
			this.autoSizeAll();
			this.host.onLayoutChange();
		});

		const header = this.panelEl.createDiv({ cls: 'csv-deck-inspector-header' });
		this.delegateSheetSwipe(header);
		const heading = header.createDiv({ cls: 'csv-deck-inspector-heading' });
		this.titleEl = heading.createDiv({ cls: 'csv-deck-inspector-title' });
		this.subtitleEl = heading.createDiv({ cls: 'csv-deck-inspector-pos' });

		const controls = header.createDiv({ cls: 'csv-deck-inspector-controls' });
		this.moreBtn = this.iconButton(controls, 'lucide-ellipsis', t('moreOptions'), (event) => {
			this.openMoreMenu(event);
		});
		const closeBtn = this.iconButton(controls, 'lucide-x', t('closeRowDetails'), () => {
			this.commitPendingEdit();
			this.host.onClose();
		});
		closeBtn.addClass('is-close');

		this.toolsEl = this.panelEl.createDiv({ cls: 'csv-deck-inspector-tools is-hidden' });
		this.fieldSearchEl = this.toolsEl.createEl('input', {
			cls: 'csv-deck-inspector-search',
			attr: { type: 'search', placeholder: t('findField') },
		});
		component.registerDomEvent(this.fieldSearchEl, 'input', () => {
			this.fieldQuery = this.fieldSearchEl.value;
			this.rerenderCurrent();
		});
		component.registerDomEvent(this.fieldSearchEl, 'keydown', (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			this.closeFieldSearch();
		});
		this.iconButton(this.toolsEl, 'lucide-x', t('close'), () => {
			this.closeFieldSearch();
		});

		this.contentEl = this.panelEl.createDiv({ cls: 'csv-deck-inspector-content' });
		this.delegateHorizontalSwipe(this.contentEl);

		// Clean left/right row navigation bar at the bottom (thumb-zone on mobile).
		this.footerEl = this.panelEl.createDiv({ cls: 'csv-deck-inspector-footer' });
		this.prevBtn = this.navButton(this.footerEl, 'prev', t('prevRow'), () => this.step(-1));
		this.footerPosEl = this.footerEl.createSpan({ cls: 'csv-deck-inspector-footer-pos' });
		this.nextBtn = this.navButton(this.footerEl, 'next', t('nextRow'), () => this.step(1));

		component.registerDomEvent(this.panelEl, 'keydown', (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
				event.preventDefault();
				this.commitPendingEdit();
				if (this.expanded) {
					this.expanded = false;
					this.updateLayout();
					this.autoSizeAll();
					return;
				}
				this.host.onClose();
				return;
			}
			if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowUp')) {
				event.preventDefault();
				this.step(-1);
				return;
			}
			if (event.altKey && (event.key === 'ArrowRight' || event.key === 'ArrowDown')) {
				event.preventDefault();
				this.step(1);
			}
		});
	}

	private iconButton(
		parent: HTMLElement,
		icon: string,
		label: string,
		onClick: (event: MouseEvent) => void,
	): HTMLButtonElement {
		const button = parent.createEl('button', {
			cls: 'clickable-icon csv-deck-inspector-btn',
			attr: { type: 'button', 'aria-label': label },
		});
		setIcon(button, icon);
		setTooltip(button, label);
		this.host.component.registerDomEvent(button, 'click', onClick);
		return button;
	}

	private navButton(
		parent: HTMLElement,
		direction: 'prev' | 'next',
		label: string,
		onClick: () => void,
	): HTMLButtonElement {
		const button = parent.createEl('button', {
			cls: `csv-deck-inspector-step is-${direction}`,
			attr: { type: 'button', 'aria-label': label },
		});
		if (direction === 'prev') {
			const icon = button.createSpan({ cls: 'csv-deck-inspector-step-icon' });
			setIcon(icon, 'lucide-chevron-left');
			button.createSpan({ text: t('prevShort') });
		} else {
			button.createSpan({ text: t('nextShort') });
			const icon = button.createSpan({ cls: 'csv-deck-inspector-step-icon' });
			setIcon(icon, 'lucide-chevron-right');
		}
		setTooltip(button, label);
		this.host.component.registerDomEvent(button, 'click', onClick);
		return button;
	}

	private openMoreMenu(event: MouseEvent): void {
		const menu = new Menu();

		menu.addItem((item) =>
			item
				.setTitle(t('copyRow'))
				.setIcon('lucide-copy')
				.setDisabled(this.renderedFields.length === 0)
				.onClick(() => void this.copyAllFields()),
		);
		menu.addItem((item) =>
			item
				.setTitle(this.showFieldSearch ? t('hideFieldSearch') : t('findFieldMenu'))
				.setIcon('lucide-search')
				.onClick(() => {
					if (this.showFieldSearch) {
						this.closeFieldSearch();
					} else {
						this.showFieldSearch = true;
						this.rerenderCurrent();
						this.fieldSearchEl.focus();
					}
				}),
		);
		menu.addItem((item) =>
			item
				.setTitle(this.hideEmpty ? t('showEmptyFields') : t('hideEmptyFields'))
				.setIcon(this.hideEmpty ? 'lucide-eye' : 'lucide-eye-off')
				.onClick(() => {
					this.hideEmpty = !this.hideEmpty;
					this.rerenderCurrent();
				}),
		);

		if (!Platform.isMobile) {
			menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle(this.expanded ? t('dockCard') : t('expandCard'))
					.setIcon(this.expanded ? 'lucide-minimize-2' : 'lucide-maximize-2')
					.onClick(() => this.toggleExpanded()),
			);
		}

		menu.showAtMouseEvent(event);
	}

	private closeFieldSearch(): void {
		this.showFieldSearch = false;
		this.fieldQuery = '';
		this.fieldSearchEl.value = '';
		this.rerenderCurrent();
	}

	private toggleExpanded(): void {
		this.commitPendingEdit();
		this.expanded = !this.expanded;
		this.updateLayout();
		this.autoSizeAll();
		this.host.onLayoutChange();
	}

	private rerenderCurrent(): void {
		if (!this.open || !this.model || !this.state) return;
		this.commitPendingEdit();
		this.render(this.doc, this.model, this.state, this.row, true);
	}

	private delegateSheetSwipe(target: HTMLElement): void {
		if (!Platform.isMobile) return;
		this.host.component.registerDomEvent(target, 'pointerdown', (event: PointerEvent) => {
			if (event.pointerType === 'mouse') return;
			const el = event.target instanceof HTMLElement ? event.target : null;
			if (el?.closest('button, input, textarea')) return;

			const startY = event.clientY;
			const startTime = Date.now();
			let dragging = false;
			let lastDy = 0;

			const move = (moved: PointerEvent) => {
				const dy = Math.max(0, moved.clientY - startY);
				if (!dragging && dy < 8) return;
				dragging = true;
				lastDy = dy;
				this.panelEl.addClass('is-sheet-dragging');
				this.panelEl.setCssProps({ '--csv-deck-sheet-drag': `${Math.round(dy)}px` });
			};

			const end = () => {
				window.removeEventListener('pointermove', move);
				window.removeEventListener('pointerup', end);
				window.removeEventListener('pointercancel', end);
				this.panelEl.removeClass('is-sheet-dragging');
				if (!dragging) return;

				const elapsed = Math.max(1, Date.now() - startTime);
				const velocity = lastDy / elapsed;
				this.panelEl.setCssProps({ '--csv-deck-sheet-drag': '0px' });
				if (lastDy >= 88 || velocity > 0.55) {
					this.commitPendingEdit();
					this.host.onClose();
				}
			};

			window.addEventListener('pointermove', move, { passive: true });
			window.addEventListener('pointerup', end);
			window.addEventListener('pointercancel', end);
		});
	}

	/**
	 * Horizontal swipe left/right on the card body to flip between rows.
	 *
	 * Stays strictly out of the way of vertical scrolling and focused textareas:
	 * horizontal tracking only locks in once lateral travel clearly outpaces
	 * vertical drift.
	 */
	private delegateHorizontalSwipe(target: HTMLElement): void {
		this.host.component.registerDomEvent(target, 'pointerdown', (event: PointerEvent) => {
			if (event.pointerType === 'mouse') return;
			const active = document.activeElement;
			if (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) return;

			const startX = event.clientX;
			const startY = event.clientY;
			const startTime = Date.now();
			let decided: 'horizontal' | 'vertical' | null = null;
			let lastDx = 0;

			const move = (moved: PointerEvent) => {
				const dx = moved.clientX - startX;
				const dy = moved.clientY - startY;
				if (decided === null) {
					if (Math.hypot(dx, dy) < 12) return;
					decided = Math.abs(dx) > Math.abs(dy) * 1.35 ? 'horizontal' : 'vertical';
				}
				if (decided !== 'horizontal') return;

				const pos = this.model ? inspectorPosition(this.model.visible, this.row) : null;
				const blocked = (dx > 0 && pos?.prev === null) || (dx < 0 && pos?.next === null);
				// Rubber-band resistance at the first and last row.
				const offset = blocked ? dx * 0.22 : clamp(dx, -110, 110);
				lastDx = dx;
				this.contentEl.addClass('is-swiping');
				this.contentEl.setCssProps({ '--csv-deck-card-swipe': `${Math.round(offset)}px` });
			};

			const end = () => {
				window.removeEventListener('pointermove', move);
				window.removeEventListener('pointerup', end);
				window.removeEventListener('pointercancel', end);
				this.contentEl.removeClass('is-swiping');
				this.contentEl.setCssProps({ '--csv-deck-card-swipe': '0px' });
				if (decided !== 'horizontal') return;

				const elapsed = Math.max(1, Date.now() - startTime);
				const velocity = Math.abs(lastDx) / elapsed;
				if (lastDx <= -56 || (lastDx < -28 && velocity > 0.45)) {
					this.step(1);
				} else if (lastDx >= 56 || (lastDx > 28 && velocity > 0.45)) {
					this.step(-1);
				}
			};

			window.addEventListener('pointermove', move, { passive: true });
			window.addEventListener('pointerup', end);
			window.addEventListener('pointercancel', end);
		});
	}

	private playSlideAnimation(): void {
		const direction = this.pendingSlide;
		this.pendingSlide = null;
		this.contentEl.removeClass('is-slide-next', 'is-slide-prev');
		if (!direction) return;
		// Force a frame boundary so repeated taps in the same direction re-trigger cleanly.
		void this.contentEl.offsetWidth;
		this.contentEl.addClass(direction === 'next' ? 'is-slide-next' : 'is-slide-prev');
	}

	private updateLayout(): void {
		const containerWidth = this.workspaceEl.clientWidth;
		const shouldOverlay = Platform.isMobile || (containerWidth > 0 && containerWidth < OVERLAY_BREAKPOINT);
		this.overlay = shouldOverlay;
		const expandedModal = this.open && this.expanded && !Platform.isMobile;

		this.workspaceEl.toggleClass('is-inspector-overlay', shouldOverlay && !expandedModal);
		this.workspaceEl.toggleClass('is-inspector-expanded', expandedModal);
		this.backdropEl.toggleClass('is-hidden', !this.open || (!shouldOverlay && !expandedModal));

		if (!shouldOverlay && !expandedModal && containerWidth > 0) {
			const maxAllowed = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, containerWidth - MIN_TABLE_WIDTH));
			if (this.width > maxAllowed) this.applyWidth(maxAllowed);
		}
	}

	private applyWidth(value: number): void {
		this.width = Math.round(clamp(value, MIN_WIDTH, MAX_WIDTH));
		this.panelEl.setCssProps({ '--csv-deck-inspector-width': `${this.width}px` });
	}

	private startResize(event: PointerEvent): void {
		event.preventDefault();
		event.stopPropagation();

		const startX = event.clientX;
		const startWidth = this.width;
		const workspaceWidth = this.workspaceEl.clientWidth;
		const maxAllowed =
			workspaceWidth > 0
				? Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, workspaceWidth - MIN_TABLE_WIDTH))
				: MAX_WIDTH;

		let dragging = false;
		this.resizeEl.setPointerCapture(event.pointerId);
		this.panelEl.addClass('is-resizing');

		const move = (moved: PointerEvent) => {
			const delta = startX - moved.clientX;
			if (!dragging && Math.abs(delta) < RESIZE_SLOP) return;
			dragging = true;
			this.applyWidth(clamp(startWidth + delta, MIN_WIDTH, maxAllowed));
		};

		const up = () => {
			this.panelEl.removeClass('is-resizing');
			this.resizeEl.removeEventListener('pointermove', move);
			this.resizeEl.removeEventListener('pointerup', up);
			this.resizeEl.removeEventListener('pointercancel', up);
			if (!dragging) return;
			this.autoSizeAll();
			this.host.onLayoutChange();
		};

		this.resizeEl.addEventListener('pointermove', move);
		this.resizeEl.addEventListener('pointerup', up);
		this.resizeEl.addEventListener('pointercancel', up);
	}

	// ---------------------------------------------------------------- render

	private renderHeaderAndFooter(
		row: number | null,
		fields: readonly RowCardField[],
		pos: ReturnType<typeof inspectorPosition>,
	): void {
		if (row === null) {
			this.titleEl.setText(t('rowDetails'));
			setTooltip(this.titleEl, '');
			this.subtitleEl.setText('');
			this.footerEl.addClass('is-hidden');
			this.moreBtn.disabled = true;
			return;
		}

		const title = primaryRowTitle(fields, row);
		this.titleEl.setText(title);
		setTooltip(this.titleEl, title);
		const rowText = formatRowNumber(row);
		this.subtitleEl.setText(pos.hidden ? `${rowText} · ${t('hiddenByFilter')}` : rowText);

		this.moreBtn.disabled = false;
		this.footerEl.removeClass('is-hidden');
		this.footerPosEl.setText(
			pos.hidden ? t('filteredBadge') : pos.total > 0 ? `${pos.position + 1} / ${pos.total}` : '',
		);
		this.prevBtn.disabled = pos.prev === null;
		this.nextBtn.disabled = pos.next === null;
	}

	private canUpdateInPlace(row: number, fields: readonly RowCardField[], searchQuery: string): boolean {
		if (this.renderedRow !== row || fields.length !== this.renderedKeys.length || this.renderedSearch !== searchQuery) {
			return false;
		}
		for (let i = 0; i < fields.length; i++) {
			const field = fields[i];
			if (!field || field.key !== this.renderedKeys[i]) return false;
			const node = this.fieldNodes.get(field.key);
			if (!node) return false;
			const editable = !field.computed && !this.host.readOnly;
			const pureLink = !field.error && isUrl(field.value);
			const editingUrl = this.editingUrlKeys.has(field.key);
			const editingPill = this.editingPillKeys.has(field.key);
			if (
				node.computed !== field.computed ||
				node.editable !== editable ||
				node.name !== field.name ||
				node.type !== field.type ||
				node.formula !== field.formula ||
				node.hiddenInTable !== field.hiddenInTable ||
				node.asPill !== field.asPill ||
				node.pureLink !== pureLink ||
				node.editingUrl !== editingUrl ||
				node.editingPill !== editingPill
			) {
				return false;
			}
		}
		return true;
	}

	private updateFieldsInPlace(fields: readonly RowCardField[], searchQuery: string): void {
		for (const field of fields) {
			const node = this.fieldNodes.get(field.key);
			if (!node) continue;
			node.columnIndex = field.columnIndex;
			node.originalValue = field.value;
			node.currentValue = field.value;
			node.cardEl.toggleClass('is-search-hit', matchesQuery(field.value, searchQuery));
			node.copyBtnEl?.toggleClass('is-hidden', field.value.trim() === '');

			if (node.pillPreviewEl) this.renderPillPreview(node.pillPreviewEl, field.value);
			if (node.checkboxEl) {
				const parsed = parseBoolean(field.value);
				node.checkboxEl.checked = parsed === true;
				node.checkboxEl.indeterminate = parsed === null && field.value.trim() !== '';
			}

			if (node.inputEl) {
				const focused = document.activeElement === node.inputEl;
				const dirty = node.inputEl.dataset['dirty'] === 'true';
				if (!focused || !dirty) {
					node.inputEl.value = field.value;
					this.setDirty(node, false);
					autoSize(node.inputEl);
					this.renderLinks(node.linksEl, field.value);
				}
			} else if (node.valueEl) {
				this.renderStaticValue(node.valueEl, node.errorEl, field, searchQuery);
				this.renderLinks(node.linksEl, field.value);
			}
		}
	}

	private rebuildFields(
		row: number,
		fields: readonly RowCardField[],
		hiddenEmptyCount: number,
		hasAnyNonEmpty: boolean,
		searchQuery: string,
	): void {
		this.renderedRow = row;
		this.renderedKeys = fields.map((field) => field.key);
		this.renderedSearch = searchQuery;
		this.fieldNodes.clear();
		this.contentEl.empty();

		if (fields.length === 0) {
			const empty = this.contentEl.createDiv({ cls: 'csv-deck-inspector-empty' });
			if (this.fieldQuery.trim()) {
				empty.createDiv({ text: t('noFieldsMatch') });
				const clearBtn = empty.createEl('button', {
					cls: 'csv-deck-inspector-clear-btn',
					text: t('clearSearch'),
					attr: { type: 'button' },
				});
				clearBtn.addEventListener('click', () => {
					this.fieldQuery = '';
					this.fieldSearchEl.value = '';
					this.rerenderCurrent();
				});
			} else {
				empty.setText(t('allFieldsEmpty'));
			}
			this.syncHiddenEmptyFooter(hiddenEmptyCount, hasAnyNonEmpty);
			return;
		}

		const group = this.contentEl.createDiv({ cls: 'csv-deck-card-group' });
		for (const field of fields) {
			const node = this.createFieldRow(group, field, searchQuery);
			this.fieldNodes.set(field.key, node);
		}
		this.syncHiddenEmptyFooter(hiddenEmptyCount, hasAnyNonEmpty);
	}

	private syncHiddenEmptyFooter(hiddenEmptyCount: number, hasAnyNonEmpty: boolean): void {
		const existing = this.contentEl.querySelector<HTMLElement>('.csv-deck-inspector-empty-toggle');
		if (!hasAnyNonEmpty || this.fieldQuery.trim() !== '') {
			existing?.remove();
			return;
		}
		const emptyTotal = this.renderedFields.filter((f) => f.value.trim() === '' && !f.error).length;
		if (emptyTotal === 0) {
			existing?.remove();
			return;
		}

		const btn =
			existing ??
			this.contentEl.createEl('button', {
				cls: 'csv-deck-inspector-empty-toggle',
				attr: { type: 'button' },
			});
		btn.empty();
		const icon = btn.createSpan({ cls: 'csv-deck-inspector-empty-toggle-icon' });
		setIcon(icon, hiddenEmptyCount > 0 ? 'lucide-chevron-down' : 'lucide-chevron-up');
		btn.createSpan({
			text: formatEmptyFieldsToggle(hiddenEmptyCount),
		});

		if (!existing) {
			btn.addEventListener('click', () => {
				this.hideEmpty = !this.hideEmpty;
				this.rerenderCurrent();
			});
		}
	}

	private createFieldRow(parent: HTMLElement, field: RowCardField, searchQuery: string): FieldNode {
		const editable = !field.computed && !this.host.readOnly;
		const pureLink = !field.error && isUrl(field.value);
		const editingUrl = pureLink && this.editingUrlKeys.has(field.key);
		const editingPill = field.asPill && this.editingPillKeys.has(field.key);
		const isEmpty = field.value.trim() === '';

		const card = parent.createDiv({ cls: 'csv-deck-card-field' });
		if (field.computed) card.addClass('is-computed');
		if (!editable && !field.computed) card.addClass('is-readonly');
		if (isEmpty) card.addClass('is-empty-field');
		if (matchesQuery(field.value, searchQuery)) card.addClass('is-search-hit');

		const head = card.createDiv({ cls: 'csv-deck-card-field-head' });
		const labelGroup = head.createDiv({ cls: 'csv-deck-card-field-label' });

		if (field.computed) {
			const mark = labelGroup.createSpan({ cls: 'csv-deck-card-computed-mark' });
			setIcon(mark, field.error ? 'lucide-alert-triangle' : 'lucide-calculator');
			if (field.error) mark.addClass('is-broken');
			if (field.formula) setTooltip(mark, field.formula);
		}

		const nameEl = labelGroup.createSpan({ cls: 'csv-deck-card-field-name', text: field.name });
		if (field.unnamed) nameEl.addClass('is-unnamed');

		if (field.computed) {
			const badge = labelGroup.createSpan({ cls: 'csv-deck-card-badge', text: t('formulaBadge') });
			if (field.formula) setTooltip(badge, field.formula);
		} else if (field.type !== 'text') {
			labelGroup.createSpan({ cls: 'csv-deck-card-badge', text: field.type });
		}

		if (field.hiddenInTable) {
			const badge = labelGroup.createSpan({ cls: 'csv-deck-card-badge is-hidden-col', text: t('hiddenInTable') });
			setTooltip(badge, t('hiddenInTableTip'));
		}

		let pillPreviewEl: HTMLElement | null = null;
		if (field.asPill && editable && !pureLink && editingPill) {
			pillPreviewEl = labelGroup.createSpan({ cls: 'csv-deck-card-pill-preview' });
			this.renderPillPreview(pillPreviewEl, field.value);
		}

		const actions = head.createDiv({ cls: 'csv-deck-card-field-actions' });

		if (pureLink && editable && !editingUrl) {
			const editUrlBtn = actions.createEl('button', {
				cls: 'clickable-icon csv-deck-card-action-btn',
				attr: { type: 'button', 'aria-label': t('editUrl') },
			});
			setIcon(editUrlBtn, 'lucide-pencil');
			setTooltip(editUrlBtn, t('editUrl'));
			editUrlBtn.addEventListener('click', (event) => {
				event.stopPropagation();
				this.editingUrlKeys.add(field.key);
				this.rerenderCurrent();
				const input = this.fieldNodes.get(field.key)?.inputEl;
				if (input) {
					input.focus();
					input.select();
				}
			});
		}

		const copyBtn = actions.createEl('button', {
			cls: 'clickable-icon csv-deck-card-copy',
			attr: { type: 'button', 'aria-label': t('copyValue') },
		});
		setIcon(copyBtn, 'lucide-copy');
		setTooltip(copyBtn, t('copyValue'));
		copyBtn.toggleClass('is-hidden', isEmpty);

		const body = card.createDiv({ cls: 'csv-deck-card-field-body' });
		const linksEl = card.createDiv({ cls: 'csv-deck-card-links is-hidden' });

		const node: FieldNode = {
			columnIndex: field.columnIndex,
			name: field.name,
			type: field.type,
			formula: field.formula,
			computed: field.computed,
			editable,
			hiddenInTable: field.hiddenInTable,
			asPill: field.asPill,
			pureLink,
			editingUrl,
			editingPill,
			originalValue: field.value,
			currentValue: field.value,
			cardEl: card,
			copyBtnEl: copyBtn,
			pillPreviewEl,
			checkboxEl: null,
			inputEl: null,
			valueEl: null,
			errorEl: null,
			linksEl,
		};

		copyBtn.addEventListener('click', (event) => {
			event.stopPropagation();
			const text = node.inputEl ? node.inputEl.value : node.currentValue;
			void this.copyText(text, copyBtn);
		});

		if (pureLink && !editingUrl) {
			// 1-tap clickable URL block: opens immediately without triggering the mobile keyboard.
			const url = field.value.trim();
			const linkBtn = body.createEl('button', {
				cls: 'csv-deck-card-url-btn',
				attr: { type: 'button' },
			});
			const linkTextWrap = linkBtn.createDiv({ cls: 'csv-deck-card-url-text' });
			const shortEl = linkTextWrap.createDiv({ cls: 'csv-deck-card-url-host' });
			appendHighlighted(shortEl, shortenUrl(url), searchQuery);
			const fullEl = linkTextWrap.createDiv({ cls: 'csv-deck-card-url-raw' });
			appendHighlighted(fullEl, url, searchQuery);

			const openIcon = linkBtn.createSpan({ cls: 'csv-deck-card-url-icon' });
			setIcon(openIcon, 'lucide-external-link');
			setTooltip(linkBtn, `${t('openLink')}: ${url}`);
			linkBtn.addEventListener('click', (event) => {
				event.stopPropagation();
				window.open(url, '_blank', 'noopener');
			});
			return node;
		}

		// 1-tap colour pill dropdown selector for pill columns.
		if (field.asPill && editable && !editingPill) {
			const trigger = body.createEl('button', {
				cls: 'csv-deck-card-pill-picker',
				attr: { type: 'button', 'aria-label': t('pickOption') },
			});
			const valueSlot = trigger.createSpan({ cls: 'csv-deck-card-pill-picker-value' });
			const trimmed = field.value.trim();
			if (trimmed) {
				const pill = valueSlot.createSpan({ cls: `csv-deck-pill is-tone-${pillTone(trimmed)}` });
				appendHighlighted(pill, trimmed, searchQuery);
			} else {
				valueSlot.createSpan({ cls: 'csv-deck-card-pill-placeholder', text: t('pickOption') });
			}
			const chev = trigger.createSpan({ cls: 'csv-deck-card-pill-picker-chevron' });
			setIcon(chev, 'lucide-chevron-down');

			trigger.addEventListener('click', (event) => {
				event.stopPropagation();
				this.openPillMenu(event, field);
			});
			return node;
		}

		if (editable) {
			const inputHost =
				field.type === 'boolean' ? body.createDiv({ cls: 'csv-deck-card-bool-row' }) : body;

			if (field.type === 'boolean') {
				const checkbox = inputHost.createEl('input', {
					cls: 'csv-deck-card-checkbox',
					attr: { type: 'checkbox', 'aria-label': field.name },
				});
				const parsed = parseBoolean(field.value);
				checkbox.checked = parsed === true;
				checkbox.indeterminate = parsed === null && field.value.trim() !== '';
				node.checkboxEl = checkbox;

				checkbox.addEventListener('change', () => {
					const next = toggleBooleanText(node.currentValue, checkbox.checked);
					if (node.inputEl) {
						node.inputEl.value = next;
						autoSize(node.inputEl);
					}
					node.currentValue = next;
					node.originalValue = next;
					this.setDirty(node, false);
					if (this.row !== null) this.host.onEditCell(this.row, node.columnIndex, next);
				});
			}

			const input = inputHost.createEl('textarea', {
				cls: `csv-deck-card-input is-${field.type}`,
				attr: { rows: '1', spellcheck: 'false', placeholder: t('emptyPlaceholder') },
			});
			input.value = field.value;
			node.inputEl = input;
			autoSize(input);

			input.addEventListener('input', () => {
				node.currentValue = input.value;
				this.setDirty(node, input.value !== node.originalValue);
				copyBtn.toggleClass('is-hidden', input.value.trim() === '');
				if (node.pillPreviewEl) this.renderPillPreview(node.pillPreviewEl, input.value);
				if (node.checkboxEl) {
					const parsed = parseBoolean(input.value);
					node.checkboxEl.checked = parsed === true;
					node.checkboxEl.indeterminate = parsed === null && input.value.trim() !== '';
				}
				this.renderLinks(node.linksEl, input.value);
				autoSize(input);
			});

			input.addEventListener('keydown', (event) => {
				if (event.key === 'Escape') {
					event.preventDefault();
					event.stopPropagation();
					input.value = node.originalValue;
					node.currentValue = node.originalValue;
					this.setDirty(node, false);
					if (node.pillPreviewEl) this.renderPillPreview(node.pillPreviewEl, node.originalValue);
					this.renderLinks(node.linksEl, node.originalValue);
					autoSize(input);
					input.blur();
					return;
				}
				if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
					event.preventDefault();
					this.commitField(node);
					input.blur();
				}
			});

			input.addEventListener('blur', () => {
				this.commitField(node);
				const exitedUrl = this.editingUrlKeys.delete(field.key);
				const exitedPill = this.editingPillKeys.delete(field.key);
				if (exitedUrl || exitedPill) {
					this.rerenderCurrent();
				}
			});
		} else {
			const valueEl = body.createDiv({ cls: `csv-deck-card-value is-${field.type}` });
			const errorEl = body.createDiv({ cls: 'csv-deck-card-error is-hidden' });
			node.valueEl = valueEl;
			node.errorEl = errorEl;
			this.renderStaticValue(valueEl, errorEl, field, searchQuery);
		}

		this.renderLinks(linksEl, field.value);
		return node;
	}

	private openPillMenu(event: MouseEvent, field: RowCardField): void {
		const options = this.host.getColumnOptions(field.key);
		const menu = new Menu();

		for (const option of options.slice(0, 30)) {
			menu.addItem((item) =>
				item
					.setTitle(option)
					.setChecked(option === field.value)
					.onClick(() => {
						if (this.row !== null) {
							this.host.onEditCell(this.row, field.columnIndex, option);
						}
					}),
			);
		}

		if (options.length > 0) menu.addSeparator();

		menu.addItem((item) =>
			item
				.setTitle(t('newOption'))
				.setIcon('lucide-pencil')
				.onClick(() => {
					this.editingPillKeys.add(field.key);
					this.rerenderCurrent();
					const input = this.fieldNodes.get(field.key)?.inputEl;
					if (input) {
						input.focus();
						input.select();
					}
				}),
		);

		if (field.value.trim() !== '') {
			menu.addItem((item) =>
				item
					.setTitle(t('clear'))
					.setIcon('lucide-x')
					.onClick(() => {
						if (this.row !== null) {
							this.host.onEditCell(this.row, field.columnIndex, '');
						}
					}),
			);
		}

		menu.showAtMouseEvent(event);
	}

	private renderPillPreview(el: HTMLElement, value: string): void {
		el.empty();
		const trimmed = value.trim();
		el.toggleClass('is-hidden', trimmed === '');
		if (!trimmed) return;
		el.createSpan({ cls: `csv-deck-pill is-tone-${pillTone(trimmed)}`, text: trimmed });
	}

	private renderStaticValue(
		valueEl: HTMLElement,
		errorEl: HTMLElement | null,
		field: RowCardField,
		searchQuery: string,
	): void {
		valueEl.empty();
		const isEmpty = field.value === '';
		valueEl.toggleClass('is-empty', isEmpty);
		valueEl.toggleClass('is-error', field.error !== null);

		if (isEmpty) {
			valueEl.setText(t('emptyPlaceholder'));
		} else if (field.asPill && field.error === null) {
			const pill = valueEl.createSpan({ cls: `csv-deck-pill is-tone-${pillTone(field.value)}` });
			appendHighlighted(pill, field.value, searchQuery);
		} else {
			appendHighlighted(valueEl, field.value, searchQuery);
		}

		if (errorEl) {
			errorEl.toggleClass('is-hidden', field.error === null);
			errorEl.setText(field.error ?? '');
		}
	}

	private renderLinks(container: HTMLElement, value: string): void {
		const links = extractLinks(value);
		container.empty();
		container.toggleClass('is-hidden', links.length === 0);
		if (links.length === 0) return;

		for (const link of links) {
			const chip = container.createEl('button', {
				cls: `csv-deck-link-chip is-${link.kind}`,
				attr: { type: 'button' },
			});
			const icon = chip.createSpan({ cls: 'csv-deck-link-chip-icon' });
			setIcon(icon, link.kind === 'url' ? 'lucide-external-link' : 'lucide-file-text');
			chip.createSpan({ cls: 'csv-deck-link-chip-text', text: link.label });
			setTooltip(chip, link.kind === 'url' ? `Open ${link.target}` : `Open note “${link.target}”`);
			chip.addEventListener('click', (event) => {
				event.stopPropagation();
				if (link.kind === 'url') {
					window.open(link.target, '_blank', 'noopener');
				} else {
					void this.host.app.workspace.openLinkText(link.target, this.host.sourcePath, false);
				}
			});
		}
	}

	private setDirty(node: FieldNode, dirty: boolean): void {
		node.cardEl.toggleClass('is-dirty', dirty);
		if (node.inputEl) {
			node.inputEl.dataset['dirty'] = dirty ? 'true' : 'false';
		}
	}

	private commitField(node: FieldNode): void {
		const input = node.inputEl;
		if (!input || this.row === null) return;
		const next = input.value;
		if (next === node.originalValue) {
			this.setDirty(node, false);
			return;
		}
		node.originalValue = next;
		node.currentValue = next;
		this.setDirty(node, false);
		this.host.onEditCell(this.row, node.columnIndex, next);
	}

	private autoSizeAll(): void {
		for (const node of this.fieldNodes.values()) {
			if (node.inputEl) autoSize(node.inputEl);
		}
	}

	// --------------------------------------------------------------- actions

	private step(delta: -1 | 1): void {
		if (!this.model) return;
		const pos = inspectorPosition(this.model.visible, this.row);
		const target = delta < 0 ? pos.prev : pos.next;
		if (target === null) return;
		this.pendingSlide = delta > 0 ? 'next' : 'prev';
		this.commitPendingEdit();
		this.host.onSelectRow(target);
	}

	private async copyAllFields(): Promise<void> {
		if (this.renderedFields.length === 0) return;
		const fields = this.renderedFields.map((field) => {
			const node = this.fieldNodes.get(field.key);
			const value = node?.inputEl ? node.inputEl.value : field.value;
			return { ...field, value };
		});
		try {
			await navigator.clipboard.writeText(formatRowCardText(fields));
			new Notice(t('copiedRowNotice'));
		} catch {
			new Notice(t('copyFailedNotice'));
		}
	}

	private async copyText(text: string, button: HTMLElement): Promise<void> {
		try {
			await navigator.clipboard.writeText(text);
		} catch {
			new Notice(t('copyFailedNotice'));
			return;
		}
		const previous = this.copyTimers.get(button);
		if (previous !== undefined) window.clearTimeout(previous);
		setIcon(button, 'lucide-check');
		button.addClass('is-copied');
		const timer = window.setTimeout(() => {
			this.copyTimers.delete(button);
			if (!button.isConnected) return;
			setIcon(button, 'lucide-copy');
			button.removeClass('is-copied');
		}, 1200);
		this.copyTimers.set(button, timer);
	}
}

export function appendHighlighted(parent: HTMLElement, text: string, query: string): void {
	const parts = splitHighlight(text, query);
	if (parts.length === 0) return;
	for (const part of parts) {
		if (part.match) parent.createEl('mark', { cls: 'csv-deck-match', text: part.text });
		else parent.appendText(part.text);
	}
}

function matchesQuery(value: string, query: string): boolean {
	if (!query) return false;
	return value.toLowerCase().includes(query.toLowerCase());
}

function autoSize(textarea: HTMLTextAreaElement): void {
	textarea.setCssProps({ height: 'auto' });
	const height = textarea.scrollHeight;
	if (height > 0) textarea.setCssProps({ height: `${height}px` });
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

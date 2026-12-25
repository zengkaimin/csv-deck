import type { Component } from 'obsidian';
import { Platform, setIcon } from 'obsidian';

import type { MessageKey } from '../i18n.ts';
import { columnLabel, t } from '../i18n.ts';
import { ICONS } from '../icons.ts';
import type { FilterOperator } from './filterBuilderModel.ts';
import {
	FILTER_OPERATORS,
	composeFilterExpression,
	operatorNeedsValue,
	parseSimpleFilter,
} from './filterBuilderModel.ts';
import type { Column } from './viewModel.ts';
import { asElement } from './dom.ts';

/**
 * Airtable-style visual Filter Builder popover (and bottom sheet on phones).
 *
 * Operates strictly in memory on the active session's filter map — never writes
 * extra files or extra data.json metadata.
 */

const OPERATOR_LABELS: Record<FilterOperator, MessageKey> = {
	contains: 'opContains',
	not_contains: 'opNotContains',
	equals: 'opEquals',
	not_equals: 'opNotEquals',
	gt: 'opGt',
	gte: 'opGte',
	lt: 'opLt',
	lte: 'opLte',
	is_empty: 'opIsEmpty',
	is_not_empty: 'opIsNotEmpty',
};

export interface FilterBuilderHost {
	readonly component: Component;
	onApplyFilter(columnKey: string, expression: string): void;
	onClearAll(): void;
	onToggleHeaderRow(): void;
	onExportFiltered?(): void;
	onClose?(): void;
}

interface DraftRow {
	id: number;
	columnKey: string;
	rawMode: boolean;
	operator: FilterOperator;
	value: string;
	rawExpression: string;
}

export class FilterBuilder {
	private readonly root: HTMLElement;
	private readonly host: FilterBuilderHost;
	private backdropEl: HTMLElement | null = null;
	private el: HTMLElement | null = null;
	private listEl: HTMLElement | null = null;
	private headerToggleEl: HTMLInputElement | null = null;
	private exportBtnEl: HTMLButtonElement | null = null;
	private anchorEl: HTMLElement | null = null;
	private listeningDoc: Document | null = null;
	private stopLayout: (() => void) | null = null;

	private columns: readonly Column[] = [];
	private drafts: DraftRow[] = [];
	private nextId = 1;
	private headerRowVisible = false;

	private readonly onDocPointerDown = (event: PointerEvent): void => {
		const target = asElement(event.target);
		if (!target || !this.el) return;
		if (this.el.contains(target) || this.anchorEl?.contains(target)) return;
		this.close();
	};

	private readonly onDocKeyDown = (event: KeyboardEvent): void => {
		if (event.isComposing || event.key !== 'Escape' || !this.el) return;
		event.preventDefault();
		event.stopPropagation();
		this.close();
	};

	constructor(root: HTMLElement, host: FilterBuilderHost) {
		this.root = root;
		this.host = host;
	}

	get isOpen(): boolean {
		return this.el !== null;
	}

	toggle(
		anchor: HTMLElement,
		columns: readonly Column[],
		filters: Record<string, string>,
		headerRowVisible: boolean,
	): void {
		if (this.el) {
			this.close();
			return;
		}
		this.open(anchor, columns, filters, headerRowVisible);
	}

	open(
		anchor: HTMLElement,
		columns: readonly Column[],
		filters: Record<string, string>,
		headerRowVisible: boolean,
	): void {
		this.close();
		this.anchorEl = anchor;
		this.columns = columns;
		this.headerRowVisible = headerRowVisible;
		this.drafts = this.buildDrafts(columns, filters);

		if (Platform.isMobile) {
			const backdrop = this.root.createDiv({ cls: 'csv-deck-popover-backdrop' });
			backdrop.addEventListener('click', () => this.close());
			this.backdropEl = backdrop;
		}

		const pop = this.root.createDiv({ cls: 'csv-deck-popover csv-deck-filter-popover' });
		this.el = pop;

		if (Platform.isMobile) {
			const handle = pop.createDiv({ cls: 'csv-deck-sheet-handle' });
			handle.createSpan({ cls: 'csv-deck-sheet-pill' });
		}

		const header = pop.createDiv({ cls: 'csv-deck-popover-header' });
		header.createSpan({ cls: 'csv-deck-popover-title', text: t('filterTitle') });

		const clearBtn = header.createEl('button', {
			cls: 'csv-deck-filter-clear-link',
			text: t('clearAll'),
			attr: { type: 'button' },
		});
		clearBtn.addEventListener('click', () => {
			this.drafts = [];
			this.host.onClearAll();
			this.renderList();
		});

		if (Platform.isMobile) {
			const closeBtn = header.createEl('button', {
				cls: 'clickable-icon csv-deck-popover-close',
				attr: { type: 'button', 'aria-label': t('close') },
			});
			setIcon(closeBtn, ICONS.close);
			closeBtn.addEventListener('click', () => this.close());
		}

		this.listEl = pop.createDiv({ cls: 'csv-deck-filter-list' });
		this.renderList();

		const footer = pop.createDiv({ cls: 'csv-deck-popover-footer csv-deck-filter-footer' });
		const addBtn = footer.createEl('button', {
			cls: 'csv-deck-filter-add-btn',
			attr: { type: 'button' },
		});
		const addIcon = addBtn.createSpan({ cls: 'csv-deck-filter-add-icon' });
		setIcon(addIcon, ICONS.plus);
		addBtn.createSpan({ text: t('addFilter') });
		addBtn.disabled = columns.length === 0;
		addBtn.addEventListener('click', () => this.addDraftRow());

		if (this.host.onExportFiltered) {
			const exportBtn = footer.createEl('button', {
				cls: 'csv-deck-filter-add-btn csv-deck-filter-export-btn',
				attr: { type: 'button' },
			});
			const exportIcon = exportBtn.createSpan({ cls: 'csv-deck-filter-add-icon' });
			setIcon(exportIcon, ICONS.table);
			exportBtn.createSpan({ text: t('exportCsvShort') });
			exportBtn.addEventListener('click', () => {
				this.close();
				this.host.onExportFiltered?.();
			});
			this.exportBtnEl = exportBtn;
			this.syncExportVisibility();
		}

		const headerToggleLabel = footer.createEl('label', { cls: 'csv-deck-filter-row-toggle' });
		const check = headerToggleLabel.createEl('input', { attr: { type: 'checkbox' } });
		check.checked = this.headerRowVisible;
		check.addEventListener('change', () => {
			this.headerRowVisible = check.checked;
			this.host.onToggleHeaderRow();
		});
		this.headerToggleEl = check;
		headerToggleLabel.createSpan({ text: t('toggleHeaderFilters') });

		if (Platform.isMobile) this.watchSheet(pop);
		else this.position(anchor);

		// The document the popover is in, which in a popout window is not the main one.
		this.listeningDoc = pop.doc;
		this.listeningDoc.addEventListener('pointerdown', this.onDocPointerDown, true);
		this.listeningDoc.addEventListener('keydown', this.onDocKeyDown, true);
	}

	syncHeaderToggle(visible: boolean): void {
		this.headerRowVisible = visible;
		if (this.headerToggleEl) this.headerToggleEl.checked = visible;
	}

	close(): void {
		if (!this.el) return;
		this.stopLayout?.();
		this.stopLayout = null;
		this.listeningDoc?.removeEventListener('pointerdown', this.onDocPointerDown, true);
		this.listeningDoc?.removeEventListener('keydown', this.onDocKeyDown, true);
		this.listeningDoc = null;
		this.backdropEl?.remove();
		this.backdropEl = null;
		this.el.remove();
		this.el = null;
		this.listEl = null;
		this.headerToggleEl = null;
		this.exportBtnEl = null;
		this.anchorEl = null;
		this.host.onClose?.();
	}

	private syncExportVisibility(): void {
		if (!this.exportBtnEl) return;
		const hasActive = this.drafts.some((draft) => {
			if (draft.rawMode) return draft.rawExpression.trim() !== '';
			return !operatorNeedsValue(draft.operator) || draft.value.trim() !== '';
		});
		this.exportBtnEl.toggleClass('is-hidden', !hasActive);
	}

	private buildDrafts(columns: readonly Column[], filters: Record<string, string>): DraftRow[] {
		const validKeys = new Set(columns.map((column) => column.key));
		const rows: DraftRow[] = [];
		for (const [key, expr] of Object.entries(filters)) {
			if (!validKeys.has(key) || expr.trim() === '') continue;
			const simple = parseSimpleFilter(expr);
			if (simple) {
				rows.push({
					id: this.nextId++,
					columnKey: key,
					rawMode: false,
					operator: simple.operator,
					value: simple.value,
					rawExpression: expr,
				});
			} else {
				rows.push({
					id: this.nextId++,
					columnKey: key,
					rawMode: true,
					operator: 'contains',
					value: '',
					rawExpression: expr,
				});
			}
		}
		return rows;
	}

	private addDraftRow(): void {
		const used = new Set(this.drafts.map((row) => row.columnKey));
		const picked = this.columns.find((column) => !used.has(column.key)) ?? this.columns[0];
		if (!picked) return;
		this.drafts.push({
			id: this.nextId++,
			columnKey: picked.key,
			rawMode: false,
			operator: 'contains',
			value: '',
			rawExpression: '',
		});
		this.renderList();
		const lastInput = this.listEl?.querySelector<HTMLInputElement>('.csv-deck-filter-row-card:last-child input');
		lastInput?.focus();
	}

	private applyDraft(draft: DraftRow): void {
		const expr = draft.rawMode
			? draft.rawExpression.trim()
			: composeFilterExpression(draft.operator, draft.value);
		this.host.onApplyFilter(draft.columnKey, expr);
		this.syncExportVisibility();
	}

	private renderList(): void {
		const list = this.listEl;
		if (!list) return;
		list.empty();

		if (this.drafts.length === 0) {
			list.createDiv({ cls: 'csv-deck-popover-empty', text: t('noFiltersYet') });
			this.syncExportVisibility();
			return;
		}
		this.syncExportVisibility();

		for (const draft of this.drafts) {
			const row = list.createDiv({ cls: 'csv-deck-filter-row-card' });

			// Column dropdown
			const colSelect = row.createEl('select', {
				cls: 'dropdown csv-deck-filter-select is-col', attr: { 'aria-label': t('filterColumn') },
			});
			for (const column of this.columns) {
				const opt = colSelect.createEl('option', {
					text: columnLabel(column),
					value: column.key,
				});
				if (column.key === draft.columnKey) opt.selected = true;
			}
			colSelect.addEventListener('change', () => {
				const oldKey = draft.columnKey;
				draft.columnKey = colSelect.value;
				if (!this.drafts.some((other) => other !== draft && other.columnKey === oldKey)) {
					this.host.onApplyFilter(oldKey, '');
				}
				this.applyDraft(draft);
			});

			if (draft.rawMode) {
				row.createSpan({ cls: 'csv-deck-filter-raw-tag', text: t('customExpression') });
				const input = row.createEl('input', {
					cls: 'csv-deck-filter-val',
					attr: { type: 'text', placeholder: t('filterValuePlaceholder'), 'aria-label': t('filterValue') },
				});
				input.value = draft.rawExpression;
				input.addEventListener('input', () => {
					draft.rawExpression = input.value;
					this.applyDraft(draft);
				});
			} else {
				// Operator dropdown
				const opSelect = row.createEl('select', {
					cls: 'dropdown csv-deck-filter-select is-op', attr: { 'aria-label': t('filterOperator') },
				});
				for (const op of FILTER_OPERATORS) {
					const opt = opSelect.createEl('option', {
						text: t(OPERATOR_LABELS[op]),
						value: op,
					});
					if (op === draft.operator) opt.selected = true;
				}

				const valInput = row.createEl('input', {
					cls: 'csv-deck-filter-val',
					attr: { type: 'text', placeholder: t('filterValuePlaceholder'), 'aria-label': t('filterValue') },
				});
				valInput.value = draft.value;
				valInput.toggleClass('is-hidden', !operatorNeedsValue(draft.operator));

				opSelect.addEventListener('change', () => {
					const matched = FILTER_OPERATORS.find((op) => op === opSelect.value);
					if (!matched) return;
					draft.operator = matched;
					const needs = operatorNeedsValue(draft.operator);
					valInput.toggleClass('is-hidden', !needs);
					this.applyDraft(draft);
					if (needs) valInput.focus();
				});

				valInput.addEventListener('input', () => {
					draft.value = valInput.value;
					this.applyDraft(draft);
				});
			}

			const removeBtn = row.createEl('button', {
				cls: 'clickable-icon csv-deck-filter-remove',
				attr: { type: 'button', 'aria-label': t('clear') },
			});
			setIcon(removeBtn, ICONS.close);
			removeBtn.addEventListener('click', () => {
				const removedKey = draft.columnKey;
				this.drafts = this.drafts.filter((item) => item.id !== draft.id);
				if (!this.drafts.some((other) => other.columnKey === removedKey)) {
					this.host.onApplyFilter(removedKey, '');
				}
				this.renderList();
			});
		}
	}

	/** A software keyboard may resize just the visual viewport, not the Obsidian pane. */
	private watchSheet(pop: HTMLElement): void {
		const win = pop.win;
		const viewport = win.visualViewport;
		let frame = 0;
		const update = () => {
			frame = 0;
			const bounds = this.root.getBoundingClientRect();
			const top = viewport?.offsetTop ?? 0;
			const bottom = Math.min(bounds.bottom, top + (viewport?.height ?? win.innerHeight));
			const height = Math.max(0, bottom - Math.max(top, bounds.top));
			pop.setCssProps({
				'--csv-deck-sheet-bottom': `${Math.max(0, bounds.bottom - bottom)}px`,
				'--csv-deck-sheet-height': `${Math.max(0, height - 6)}px`,
			});
			pop.toggleClass('is-short', height < 420);
			const active = asElement(pop.doc.activeElement);
			if (!active || !pop.contains(active)) return;
			const panel = pop.getBoundingClientRect();
			const row = active.closest('.csv-deck-filter-row-card')?.getBoundingClientRect();
			const target = row && row.height + 12 < panel.height ? row : active.getBoundingClientRect();
			if (target.bottom > panel.bottom - 6) pop.scrollTop += target.bottom - panel.bottom + 6;
			else if (target.top < panel.top + 6) pop.scrollTop += target.top - panel.top - 6;
		};
		const schedule = () => {
			if (!frame) frame = win.requestAnimationFrame(update);
		};
		const observer = new ResizeObserver(schedule);
		observer.observe(this.root);
		if (this.listEl) observer.observe(this.listEl);
		pop.addEventListener('focusin', schedule);
		viewport?.addEventListener('resize', schedule);
		viewport?.addEventListener('scroll', schedule);
		update();
		this.stopLayout = () => {
			observer.disconnect();
			if (frame) win.cancelAnimationFrame(frame);
			pop.removeEventListener('focusin', schedule);
			viewport?.removeEventListener('resize', schedule);
			viewport?.removeEventListener('scroll', schedule);
		};
	}

	private position(anchor: HTMLElement): void {
		if (!this.el) return;
		const rootRect = this.root.getBoundingClientRect();
		const anchorRect = anchor.getBoundingClientRect();
		const width = Math.min(440, Math.max(300, rootRect.width - 16));
		const left = Math.max(8, Math.min(anchorRect.left - rootRect.left, rootRect.width - width - 8));
		const top = Math.max(8, anchorRect.bottom - rootRect.top + 6);
		this.el.setCssProps({
			left: `${Math.round(left)}px`,
			top: `${Math.round(top)}px`,
			width: `${Math.round(width)}px`,
		});
	}
}

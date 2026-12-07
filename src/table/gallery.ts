import type { Component } from 'obsidian';
import { setIcon } from 'obsidian';

import { formatMoreFields, formatRowNumber, t } from '../i18n.ts';
import { isUrl } from './fields.ts';
import { appendHighlighted } from './inspector.ts';
import type { RowGroup } from './viewHelpers.ts';
import { buildGroups, pillTone, shortenUrl, visibleColumnsOf } from './viewHelpers.ts';
import type { Column, TableModel, ViewState } from './viewModel.ts';
import { CELL_ERROR, isFiltering } from './viewModel.ts';

/**
 * Airtable-style Gallery view: renders rows as a responsive grid of scannable
 * cards, optionally organised under collapsible group headers.
 *
 * Clicking or activating any card selects the row and opens/updates the row
 * card inspector so all fields remain readable and editable. Large files
 * paginate cleanly so switching to Gallery never stalls the UI.
 */

const PAGE_STEP = 120;
const CARD_PREVIEW_FIELDS = 5;

export interface GalleryHost {
	readonly component: Component;
	readonly readOnly: boolean;
	onSelectCard(rowIndex: number): void;
	onRowContextMenu(event: MouseEvent, rowIndex: number): void;
	onToggleGroup(groupKey: string): void;
	onAddRow(): void;
	onShowAllColumns(): void;
}

export class GalleryView {
	private readonly containerEl: HTMLElement;
	private readonly host: GalleryHost;
	private limit = PAGE_STEP;
	private lastModel: TableModel | null = null;
	private lastState: ViewState | null = null;
	private lastCollapsed: ReadonlySet<string> = new Set();
	private lastHighlighted: number | null = null;

	constructor(workspaceEl: HTMLElement, host: GalleryHost) {
		this.host = host;
		this.containerEl = workspaceEl.createDiv({ cls: 'csv-deck-gallery is-hidden' });
		this.delegate();
	}

	resetPagination(): void {
		this.limit = PAGE_STEP;
	}

	render(
		model: TableModel,
		state: ViewState,
		collapsed: ReadonlySet<string>,
		highlightedRow: number | null,
		visible: boolean,
	): void {
		this.lastModel = model;
		this.lastState = state;
		this.lastCollapsed = collapsed;
		this.lastHighlighted = highlightedRow;

		this.containerEl.toggleClass('is-hidden', !visible);
		if (!visible) return;

		this.containerEl.empty();
		const columns = visibleColumnsOf(model.columns, state.hidden);

		if (columns.length === 0) {
			const empty = this.containerEl.createDiv({ cls: 'csv-deck-gallery-empty' });
			empty.createDiv({
				text: model.columns.length === 0 ? t('noColumnsYet') : t('allColumnsHidden'),
			});
			if (model.columns.length > 0) {
				const btn = empty.createEl('button', {
					cls: 'csv-deck-gallery-empty-action',
					text: t('showAllColumns'),
					attr: { type: 'button' },
				});
				btn.addEventListener('click', () => this.host.onShowAllColumns());
			}
			return;
		}

		if (model.visible.length === 0) {
			const empty = this.containerEl.createDiv({ cls: 'csv-deck-gallery-empty' });
			const filtering = isFiltering(state);
			empty.createDiv({
				text: filtering ? t('noRowsMatch') : t('headerOnly'),
			});
			if (!filtering && !this.host.readOnly) {
				const btn = empty.createEl('button', {
					cls: 'csv-deck-gallery-empty-action',
					text: t('addRow'),
					attr: { type: 'button' },
				});
				btn.addEventListener('click', () => this.host.onAddRow());
			}
			return;
		}

		const pillSet = new Set(state.pills);
		const searchQuery = state.search.trim();
		const grouped = buildGroups(model, state.groupBy);

		if (grouped) {
			this.renderGrouped(model, columns, grouped.column, grouped.groups, collapsed, pillSet, searchQuery, highlightedRow);
			return;
		}

		const grid = this.containerEl.createDiv({ cls: 'csv-deck-gallery-grid' });
		const shown = Math.min(model.visible.length, this.limit);
		for (let i = 0; i < shown; i++) {
			const rowIndex = model.visible[i];
			if (rowIndex !== undefined) {
				this.renderCard(grid, model, columns, rowIndex, pillSet, searchQuery, highlightedRow === rowIndex);
			}
		}

		if (shown < model.visible.length) {
			this.renderLoadMore(shown, model.visible.length);
		}
	}

	syncHighlight(rowIndex: number | null): void {
		this.lastHighlighted = rowIndex;
		const target = rowIndex !== null ? String(rowIndex) : null;
		for (const card of Array.from(this.containerEl.querySelectorAll<HTMLElement>('.csv-deck-gallery-card'))) {
			card.toggleClass('is-inspected', target !== null && card.dataset['row'] === target);
		}
	}

	destroy(): void {
		this.containerEl.remove();
	}

	private renderGrouped(
		model: TableModel,
		columns: readonly Column[],
		groupColumn: Column,
		groups: readonly RowGroup[],
		collapsed: ReadonlySet<string>,
		pillSet: ReadonlySet<string>,
		searchQuery: string,
		highlightedRow: number | null,
	): void {
		let remaining = this.limit;
		let totalExpandedRows = 0;

		for (const group of groups) {
			const isCollapsed = collapsed.has(group.key);
			if (!isCollapsed) totalExpandedRows += group.rows.length;

			const section = this.containerEl.createDiv({ cls: 'csv-deck-gallery-group' });
			const header = section.createEl('button', {
				cls: 'csv-deck-gallery-group-header',
				attr: { type: 'button', 'aria-expanded': String(!isCollapsed) },
			});
			header.dataset['group'] = group.key;
			if (isCollapsed) header.addClass('is-collapsed');

			const chevron = header.createSpan({ cls: 'csv-deck-group-chevron' });
			setIcon(chevron, 'lucide-chevron-down');

			if (!group.empty && pillSet.has(groupColumn.key)) {
				header.createSpan({ cls: `csv-deck-pill is-tone-${pillTone(group.key)}`, text: group.label });
			} else {
				const label = header.createSpan({ cls: 'csv-deck-group-label', text: group.label });
				if (group.empty) label.addClass('is-empty');
			}

			header.createSpan({ cls: 'csv-deck-group-count', text: String(group.rows.length) });

			if (isCollapsed || remaining <= 0) continue;

			const grid = section.createDiv({ cls: 'csv-deck-gallery-grid' });
			const take = Math.min(group.rows.length, remaining);
			for (let i = 0; i < take; i++) {
				const rowIndex = group.rows[i];
				if (rowIndex !== undefined) {
					this.renderCard(grid, model, columns, rowIndex, pillSet, searchQuery, highlightedRow === rowIndex);
				}
			}
			remaining -= take;
		}

		if (totalExpandedRows > this.limit) {
			this.renderLoadMore(this.limit, totalExpandedRows);
		}
	}

	private renderCard(
		parent: HTMLElement,
		model: TableModel,
		columns: readonly Column[],
		rowIndex: number,
		pillSet: ReadonlySet<string>,
		searchQuery: string,
		inspected: boolean,
	): void {
		const card = parent.createEl('article', {
			cls: 'csv-deck-gallery-card',
			attr: { tabindex: '0', role: 'button' },
		});
		card.dataset['row'] = String(rowIndex);
		if (inspected) card.addClass('is-inspected');

		const primary = columns[0];
		const header = card.createDiv({ cls: 'csv-deck-gallery-card-head' });
		const titleEl = header.createDiv({ cls: 'csv-deck-gallery-card-title' });
		if (primary) {
			const text = model.values.text(rowIndex, primary).trim();
			if (text) appendHighlighted(titleEl, text, searchQuery);
			else {
				titleEl.addClass('is-empty');
				titleEl.setText(formatRowNumber(rowIndex));
			}
		}
		const meta = header.createDiv({ cls: 'csv-deck-gallery-card-meta' });
		meta.createSpan({ cls: 'csv-deck-gallery-card-num', text: `#${rowIndex}` });
		const arrow = meta.createSpan({ cls: 'csv-deck-gallery-card-chevron' });
		setIcon(arrow, 'lucide-chevron-right');

		const rest = columns.slice(1);
		const preview = rest.slice(0, CARD_PREVIEW_FIELDS);
		if (preview.length > 0) {
			const body = card.createDiv({ cls: 'csv-deck-gallery-card-fields' });
			for (const column of preview) {
				const value = model.values.text(rowIndex, column);
				const item = body.createDiv({ cls: 'csv-deck-gallery-field' });
				item.createDiv({
					cls: 'csv-deck-gallery-field-label',
					text: column.name || `Column ${column.index + 1}`,
				});
				const valEl = item.createDiv({ cls: `csv-deck-gallery-field-value is-${column.type}` });
				if (value === '') {
					valEl.addClass('is-empty');
					valEl.setText('—');
				} else if (column.computed && value === CELL_ERROR) {
					valEl.addClass('is-error');
					valEl.setText(value);
				} else if (pillSet.has(column.key)) {
					const pill = valEl.createSpan({ cls: `csv-deck-pill is-tone-${pillTone(value)}` });
					appendHighlighted(pill, value, searchQuery);
				} else if (isUrl(value)) {
					const url = value.trim();
					const link = valEl.createEl('button', {
						cls: 'csv-deck-gallery-url',
						attr: { type: 'button' },
					});
					link.dataset['url'] = url;
					const textSpan = link.createSpan({ cls: 'csv-deck-gallery-url-text' });
					appendHighlighted(textSpan, shortenUrl(url), searchQuery);
					const iconSpan = link.createSpan({ cls: 'csv-deck-gallery-url-icon' });
					setIcon(iconSpan, 'lucide-external-link');
				} else {
					appendHighlighted(valEl, value, searchQuery);
				}
			}
		}

		const extraHidden = model.columns.length - columns.length;
		const moreInCard = Math.max(0, rest.length - CARD_PREVIEW_FIELDS) + extraHidden;
		if (moreInCard > 0) {
			card.createDiv({
				cls: 'csv-deck-gallery-card-more',
				text: formatMoreFields(moreInCard),
			});
		}
	}

	private renderLoadMore(shown: number, total: number): void {
		const bar = this.containerEl.createDiv({ cls: 'csv-deck-gallery-more-bar' });
		const btn = bar.createEl('button', {
			cls: 'csv-deck-gallery-load-more',
			text: `Show more (${shown} of ${total} shown)`,
			attr: { type: 'button' },
		});
		btn.addEventListener('click', () => {
			this.limit += PAGE_STEP;
			if (this.lastModel && this.lastState) {
				this.render(this.lastModel, this.lastState, this.lastCollapsed, this.lastHighlighted, true);
			}
		});
	}

	private delegate(): void {
		const component = this.host.component;

		component.registerDomEvent(this.containerEl, 'click', (event: MouseEvent) => {
			const target = event.target instanceof HTMLElement ? event.target : null;
			if (!target) return;

			const urlBtn = target.closest<HTMLElement>('.csv-deck-gallery-url');
			if (urlBtn && urlBtn.dataset['url']) {
				event.stopPropagation();
				window.open(urlBtn.dataset['url'], '_blank', 'noopener');
				return;
			}

			const groupBtn = target.closest<HTMLElement>('.csv-deck-gallery-group-header');
			if (groupBtn && groupBtn.dataset['group'] !== undefined) {
				this.host.onToggleGroup(groupBtn.dataset['group']);
				return;
			}

			const card = target.closest<HTMLElement>('.csv-deck-gallery-card');
			if (!card) return;
			const rowIndex = Number(card.dataset['row']);
			if (Number.isInteger(rowIndex)) this.host.onSelectCard(rowIndex);
		});

		component.registerDomEvent(this.containerEl, 'keydown', (event: KeyboardEvent) => {
			if (event.key !== 'Enter' && event.key !== ' ') return;
			const target = event.target instanceof HTMLElement ? event.target : null;
			const card = target?.closest<HTMLElement>('.csv-deck-gallery-card');
			if (!card) return;
			const rowIndex = Number(card.dataset['row']);
			if (!Number.isInteger(rowIndex)) return;
			event.preventDefault();
			this.host.onSelectCard(rowIndex);
		});

		component.registerDomEvent(this.containerEl, 'contextmenu', (event: MouseEvent) => {
			const target = event.target instanceof HTMLElement ? event.target : null;
			const card = target?.closest<HTMLElement>('.csv-deck-gallery-card');
			if (!card) return;
			const rowIndex = Number(card.dataset['row']);
			if (!Number.isInteger(rowIndex)) return;
			event.preventDefault();
			this.host.onRowContextMenu(event, rowIndex);
		});
	}
}

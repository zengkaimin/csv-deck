import type { Component } from 'obsidian';
import { Menu, Notice, setIcon, setTooltip } from 'obsidian';

import { formatShowMore, t } from '../i18n.ts';
import { ICONS } from '../icons.ts';
import { isUrl } from './fields.ts';
import { appendHighlighted } from './inspector.ts';
import type { CompiledRule } from './richFields.ts';
import { compileConditionalRules, matchRowRuleTone, resolveOptionTone } from './richFields.ts';
import { renderRichValue } from './richRender.ts';
import type { RowGroup } from './viewHelpers.ts';
import { buildGroups, pickBoardColumn, shortenUrl, visibleColumnsOf } from './viewHelpers.ts';
import type { Column, TableModel, ViewState } from './viewModel.ts';
import { CELL_ERROR, isFiltering } from './viewModel.ts';

/**
 * Session-only Kanban Board view.
 *
 * Groups visible rows into horizontal swimlanes by an editable column and lets
 * cards drag across lanes to update that cell directly in the CSV. Nothing
 * about board mode is persisted to `data.json` or companion files.
 */

const CARD_PREVIEW_FIELDS = 3;
const LANE_CARD_LIMIT = 80;

export interface BoardHost {
	readonly component: Component;
	readonly readOnly: boolean;
	onSelectCard(rowIndex: number): void;
	onRowContextMenu(event: MouseEvent, rowIndex: number): void;
	onMoveCard(rowIndex: number, columnIndex: number, newValue: string): void;
	onAddCardInLane(columnIndex: number, laneValue: string): void;
	onChangeBoardColumn(columnKey: string): void;
	onClearFilters?(): void;
}

export class BoardView {
	private readonly containerEl: HTMLElement;
	private readonly host: BoardHost;
	private barEl!: HTMLElement;
	private colBtnEl!: HTMLButtonElement;
	private colLabelEl!: HTMLElement;
	private lanesEl!: HTMLElement;

	private model: TableModel | null = null;
	private state: ViewState | null = null;
	private boardColumn: Column | null = null;
	private orderedRows: number[] = [];
	private draggedRow: number | null = null;
	private compiledRules: CompiledRule[] = [];
	private readonly laneLimits = new Map<string, number>();
	private lastPreferredColumn: string | null = null;
	private lastHighlighted: number | null = null;

	constructor(workspaceEl: HTMLElement, host: BoardHost) {
		this.host = host;
		this.containerEl = workspaceEl.createDiv({ cls: 'csv-deck-board is-hidden' });
		this.buildChrome();
		this.delegate();
	}

	resetPagination(): void {
		this.laneLimits.clear();
	}

	render(
		model: TableModel,
		state: ViewState,
		preferredColumnKey: string | null,
		highlightedRow: number | null,
		visible: boolean,
	): void {
		this.model = model;
		this.state = state;
		this.lastPreferredColumn = preferredColumnKey;
		this.lastHighlighted = highlightedRow;
		this.containerEl.toggleClass('is-hidden', !visible);
		if (!visible) return;
		this.compiledRules = compileConditionalRules(state.conditionalRules, model.columns);

		const pillSet = new Set(state.pills);
		const boardCol = pickBoardColumn(model, pillSet, preferredColumnKey ?? state.groupBy);
		this.boardColumn = boardCol;

		this.barEl.toggleClass('is-hidden', boardCol === null);
		if (boardCol) {
			this.colLabelEl.setText(boardCol.name || `Column ${boardCol.index + 1}`);
		}

		this.lanesEl.empty();
		this.orderedRows = [];

		if (!boardCol || model.columns.length === 0) {
			this.lanesEl.createDiv({ cls: 'csv-deck-gallery-empty', text: t('boardNoColumns') });
			return;
		}

		const grouped = buildGroups(model, boardCol.key);
		const groups: RowGroup[] = grouped ? grouped.groups : [];
		if (groups.length === 0) {
			const empty = this.lanesEl.createDiv({ cls: 'csv-deck-gallery-empty' });
			const filtering = isFiltering(state);
			empty.createDiv({ text: filtering ? t('noRowsMatch') : t('headerOnly') });
			if (filtering && this.host.onClearFilters) {
				const btn = empty.createEl('button', {
					cls: 'csv-deck-gallery-empty-action',
					text: t('clearFilters'),
					attr: { type: 'button' },
				});
				btn.addEventListener('click', () => this.host.onClearFilters?.());
			}
			return;
		}

		for (const group of groups) {
			for (const rowIndex of group.rows) this.orderedRows.push(rowIndex);
		}

		const visibleCols = visibleColumnsOf(model.columns, state.hidden);
		const cardCols = visibleCols.length > 0 ? visibleCols : model.columns;
		const searchQuery = state.search.trim();
		const canDrag = !this.host.readOnly && !boardCol.computed;

		for (const group of groups) {
			this.renderLane(model, boardCol, cardCols, group, pillSet, searchQuery, highlightedRow, canDrag);
		}
	}

	syncHighlight(rowIndex: number | null): void {
		const target = rowIndex !== null ? String(rowIndex) : null;
		for (const card of Array.from(this.lanesEl.querySelectorAll<HTMLElement>('.csv-deck-board-card'))) {
			card.toggleClass('is-inspected', target !== null && card.dataset['row'] === target);
		}
	}

	rowOrder(): number[] {
		return this.orderedRows;
	}

	scrollCardIntoView(rowIndex: number): void {
		const card = this.lanesEl.querySelector<HTMLElement>(`.csv-deck-board-card[data-row="${rowIndex}"]`);
		card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}

	focusCard(rowIndex: number | null): void {
		const card =
			(rowIndex !== null
				? this.lanesEl.querySelector<HTMLElement>(`.csv-deck-board-card[data-row="${rowIndex}"]`)
				: null) ?? this.lanesEl.querySelector<HTMLElement>('.csv-deck-board-card');
		if (!card) return;
		card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		card.focus({ preventScroll: true });
	}

	destroy(): void {
		this.containerEl.remove();
	}

	private buildChrome(): void {
		this.barEl = this.containerEl.createDiv({ cls: 'csv-deck-board-bar' });
		this.barEl.createSpan({ cls: 'csv-deck-board-bar-hint', text: t('boardGroupBy') });

		this.colBtnEl = this.barEl.createEl('button', {
			cls: 'csv-deck-board-col-btn',
			attr: { type: 'button' },
		});
		this.colLabelEl = this.colBtnEl.createSpan({ cls: 'csv-deck-board-col-label' });
		const chev = this.colBtnEl.createSpan({ cls: 'csv-deck-board-col-chevron' });
		setIcon(chev, ICONS.chevronDown);
		this.host.component.registerDomEvent(this.colBtnEl, 'click', (event: MouseEvent) => {
			this.openColumnMenu(event);
		});

		this.lanesEl = this.containerEl.createDiv({ cls: 'csv-deck-board-lanes' });
	}

	private openColumnMenu(event: MouseEvent): void {
		const model = this.model;
		if (!model) return;
		const menu = new Menu();
		for (const column of model.columns) {
			menu.addItem((item) =>
				item
					.setTitle(column.name || `Column ${column.index + 1}`)
					.setChecked(this.boardColumn?.key === column.key)
					.onClick(() => this.host.onChangeBoardColumn(column.key)),
			);
		}
		menu.showAtMouseEvent(event);
	}

	private renderLane(
		model: TableModel,
		boardCol: Column,
		cardCols: readonly Column[],
		group: RowGroup,
		pillSet: ReadonlySet<string>,
		searchQuery: string,
		highlightedRow: number | null,
		canDrag: boolean,
	): void {
		const lane = this.lanesEl.createDiv({ cls: 'csv-deck-board-lane' });
		lane.dataset['lane'] = group.key;

		const head = lane.createDiv({ cls: 'csv-deck-board-lane-head' });
		const titleWrap = head.createDiv({ cls: 'csv-deck-board-lane-title' });
		if (group.empty) {
			titleWrap.createSpan({ cls: 'csv-deck-group-label is-empty', text: t('boardEmptyColumn') });
		} else {
			const tone = resolveOptionTone(group.key, this.state?.optionColors[boardCol.key]);
			titleWrap.createSpan({
				cls: `csv-deck-pill is-tone-${tone}`,
				text: group.label,
			});
		}
		titleWrap.createSpan({ cls: 'csv-deck-group-count', text: String(group.rows.length) });

		if (!this.host.readOnly && !boardCol.computed) {
			const addBtn = head.createEl('button', {
				cls: 'clickable-icon csv-deck-board-lane-add',
				attr: { type: 'button', 'aria-label': t('boardAddCard') },
			});
			setIcon(addBtn, ICONS.plus);
			setTooltip(addBtn, t('boardAddCard'));
			addBtn.addEventListener('click', (event) => {
				event.stopPropagation();
				this.host.onAddCardInLane(boardCol.index, group.key);
			});
		}

		const body = lane.createDiv({ cls: 'csv-deck-board-lane-body' });
		const limit = this.laneLimits.get(group.key) ?? LANE_CARD_LIMIT;
		const shown = Math.min(group.rows.length, limit);
		for (let i = 0; i < shown; i++) {
			const rowIndex = group.rows[i];
			if (rowIndex !== undefined) {
				this.renderCard(body, model, boardCol, cardCols, rowIndex, pillSet, searchQuery, highlightedRow === rowIndex, canDrag);
			}
		}

		if (shown < group.rows.length) {
			const moreBtn = body.createEl('button', {
				cls: 'csv-deck-board-lane-more',
				text: formatShowMore(shown, group.rows.length),
				attr: { type: 'button' },
			});
			moreBtn.addEventListener('click', (event) => {
				event.stopPropagation();
				this.laneLimits.set(group.key, limit + LANE_CARD_LIMIT);
				if (this.model && this.state) {
					this.render(this.model, this.state, this.lastPreferredColumn, this.lastHighlighted, true);
				}
			});
		}
	}

	private renderCard(
		parent: HTMLElement,
		model: TableModel,
		boardCol: Column,
		cardCols: readonly Column[],
		rowIndex: number,
		pillSet: ReadonlySet<string>,
		searchQuery: string,
		inspected: boolean,
		canDrag: boolean,
	): void {
		const card = parent.createEl('article', {
			cls: 'csv-deck-board-card',
			attr: { tabindex: '0', role: 'button' },
		});
		card.dataset['row'] = String(rowIndex);
		if (inspected) card.addClass('is-inspected');
		const rowTone = matchRowRuleTone(this.compiledRules, rowIndex, model);
		if (rowTone !== null) card.addClass('is-rule-card', `is-rule-tone-${rowTone}`);
		if (canDrag) card.setAttr('draggable', 'true');

		const primary = cardCols[0];
		const header = card.createDiv({ cls: 'csv-deck-gallery-card-head' });
		const titleEl = header.createDiv({ cls: 'csv-deck-board-card-title' });
		if (primary) {
			const text = model.values.text(rowIndex, primary).trim();
			if (text) appendHighlighted(titleEl, text, searchQuery);
			else {
				titleEl.addClass('is-empty');
				titleEl.setText(`#${rowIndex}`);
			}
		}
		header.createSpan({ cls: 'csv-deck-gallery-card-num', text: `#${rowIndex}` });

		const previewCols = cardCols
			.filter((column) => column !== primary && column.key !== boardCol.key)
			.slice(0, CARD_PREVIEW_FIELDS);

		if (previewCols.length > 0) {
			const fields = card.createDiv({ cls: 'csv-deck-board-card-fields' });
			for (const column of previewCols) {
				const value = model.values.text(rowIndex, column);
				if (value.trim() === '') continue;
				const item = fields.createDiv({ cls: 'csv-deck-gallery-field' });
				item.createDiv({
					cls: 'csv-deck-gallery-field-label',
					text: column.name || `Column ${column.index + 1}`,
				});
				const valEl = item.createDiv({ cls: `csv-deck-gallery-field-value is-${column.type}` });
				const format = this.state?.fieldFormats[column.key];
				const colColors = this.state?.optionColors[column.key];
				if (column.computed && value === CELL_ERROR) {
					valEl.addClass('is-error');
					valEl.setText(value);
				} else if (format && renderRichValue(valEl, value, format, { colColors, searchQuery })) {
					// Rendered by shared rich-field renderer.
				} else if (pillSet.has(column.key)) {
					const pill = valEl.createSpan({ cls: `csv-deck-pill is-tone-${resolveOptionTone(value, colColors)}` });
					appendHighlighted(pill, value, searchQuery);
				} else if (isUrl(value)) {
					const url = value.trim();
					const link = valEl.createEl('button', { cls: 'csv-deck-gallery-url', attr: { type: 'button' } });
					link.dataset['url'] = url;
					const textSpan = link.createSpan({ cls: 'csv-deck-gallery-url-text' });
					appendHighlighted(textSpan, shortenUrl(url), searchQuery);
					const iconSpan = link.createSpan({ cls: 'csv-deck-gallery-url-icon' });
					setIcon(iconSpan, ICONS.external);
				} else {
					appendHighlighted(valEl, value, searchQuery);
				}
			}
		}
	}

	private delegate(): void {
		const component = this.host.component;

		component.registerDomEvent(this.lanesEl, 'click', (event: MouseEvent) => {
			const target = event.target instanceof HTMLElement ? event.target : null;
			if (!target) return;

			const urlBtn = target.closest<HTMLElement>('.csv-deck-gallery-url');
			if (urlBtn && urlBtn.dataset['url']) {
				event.stopPropagation();
				window.open(urlBtn.dataset['url'], '_blank', 'noopener');
				return;
			}

			const card = target.closest<HTMLElement>('.csv-deck-board-card');
			if (!card) return;
			const rowIndex = Number(card.dataset['row']);
			if (Number.isInteger(rowIndex)) this.host.onSelectCard(rowIndex);
		});

		component.registerDomEvent(this.lanesEl, 'keydown', (event: KeyboardEvent) => {
			if (event.metaKey || event.ctrlKey || event.altKey) return;
			const target = event.target instanceof HTMLElement ? event.target : null;
			const card = target?.closest<HTMLElement>('.csv-deck-board-card');
			if (!card) return;
			const rowIndex = Number(card.dataset['row']);
			if (!Number.isInteger(rowIndex)) return;

			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				this.host.onSelectCard(rowIndex);
				return;
			}

			const lane = card.closest<HTMLElement>('.csv-deck-board-lane');
			if (!lane) return;
			const lanes = Array.from(this.lanesEl.querySelectorAll<HTMLElement>('.csv-deck-board-lane'));
			const laneIdx = lanes.indexOf(lane);
			if (laneIdx < 0) return;

			// Shift + Left/Right moves the card directly to the adjacent swimlane.
			if (event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
				const boardCol = this.boardColumn;
				if (!boardCol || boardCol.computed || this.host.readOnly) return;
				const destLane = lanes[laneIdx + (event.key === 'ArrowRight' ? 1 : -1)];
				if (!destLane || destLane.dataset['lane'] === undefined) return;
				event.preventDefault();
				this.host.onMoveCard(rowIndex, boardCol.index, destLane.dataset['lane']);
				this.focusCard(rowIndex);
				return;
			}

			if (event.shiftKey) return;

			const laneCards = Array.from(lane.querySelectorAll<HTMLElement>('.csv-deck-board-card'));
			const cardIdx = laneCards.indexOf(card);
			if (cardIdx < 0) return;

			if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
				const nextIdx =
					event.key === 'Home'
						? 0
						: event.key === 'End'
							? laneCards.length - 1
							: Math.max(0, Math.min(laneCards.length - 1, cardIdx + (event.key === 'ArrowDown' ? 1 : -1)));
				const nextCard = laneCards[nextIdx];
				if (!nextCard || nextCard === card) return;
				event.preventDefault();
				nextCard.scrollIntoView({ block: 'nearest', inline: 'nearest' });
				nextCard.focus({ preventScroll: true });
				return;
			}

			if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
				const dir = event.key === 'ArrowRight' ? 1 : -1;
				for (let i = laneIdx + dir; i >= 0 && i < lanes.length; i += dir) {
					const targetLane = lanes[i];
					if (!targetLane) continue;
					const targetCards = Array.from(targetLane.querySelectorAll<HTMLElement>('.csv-deck-board-card'));
					if (targetCards.length === 0) continue;
					const nextCard = targetCards[Math.min(cardIdx, targetCards.length - 1)];
					if (!nextCard) continue;
					event.preventDefault();
					nextCard.scrollIntoView({ block: 'nearest', inline: 'nearest' });
					nextCard.focus({ preventScroll: true });
					return;
				}
			}
		});

		component.registerDomEvent(this.lanesEl, 'contextmenu', (event: MouseEvent) => {
			const target = event.target instanceof HTMLElement ? event.target : null;
			const card = target?.closest<HTMLElement>('.csv-deck-board-card');
			if (!card) return;
			const rowIndex = Number(card.dataset['row']);
			if (!Number.isInteger(rowIndex)) return;
			event.preventDefault();
			this.host.onRowContextMenu(event, rowIndex);
		});

		// Drag-and-drop across swimlanes directly edits the row's lane cell.
		component.registerDomEvent(this.lanesEl, 'dragstart', (event: DragEvent) => {
			const target = event.target instanceof HTMLElement ? event.target : null;
			const card = target?.closest<HTMLElement>('.csv-deck-board-card');
			if (!card) return;
			if (this.host.readOnly || this.boardColumn?.computed) {
				event.preventDefault();
				new Notice(t('boardReadOnlyDrag'));
				return;
			}
			const rowIndex = Number(card.dataset['row']);
			if (!Number.isInteger(rowIndex)) return;
			this.draggedRow = rowIndex;
			card.addClass('is-dragging');
			event.dataTransfer?.setData('text/plain', String(rowIndex));
			if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
		});

		component.registerDomEvent(this.lanesEl, 'dragend', () => {
			this.draggedRow = null;
			for (const el of Array.from(this.lanesEl.querySelectorAll('.is-dragging, .is-drop-target'))) {
				el.removeClass('is-dragging', 'is-drop-target');
			}
		});

		component.registerDomEvent(this.lanesEl, 'dragover', (event: DragEvent) => {
			if (this.draggedRow === null) return;
			const target = event.target instanceof HTMLElement ? event.target : null;
			const lane = target?.closest<HTMLElement>('.csv-deck-board-lane');
			if (!lane) return;
			event.preventDefault();
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
			for (const other of Array.from(this.lanesEl.querySelectorAll('.csv-deck-board-lane.is-drop-target'))) {
				if (other !== lane) other.removeClass('is-drop-target');
			}
			lane.addClass('is-drop-target');
		});

		component.registerDomEvent(this.lanesEl, 'dragleave', (event: DragEvent) => {
			const target = event.target instanceof HTMLElement ? event.target : null;
			const lane = target?.closest<HTMLElement>('.csv-deck-board-lane');
			const related = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : null;
			if (lane && (!related || !lane.contains(related))) {
				lane.removeClass('is-drop-target');
			}
		});

		component.registerDomEvent(this.lanesEl, 'drop', (event: DragEvent) => {
			const target = event.target instanceof HTMLElement ? event.target : null;
			const lane = target?.closest<HTMLElement>('.csv-deck-board-lane');
			const rowIndex = this.draggedRow;
			const boardCol = this.boardColumn;
			this.draggedRow = null;
			for (const el of Array.from(this.lanesEl.querySelectorAll('.is-dragging, .is-drop-target'))) {
				el.removeClass('is-dragging', 'is-drop-target');
			}
			if (!lane || rowIndex === null || !boardCol || boardCol.computed || this.host.readOnly) return;
			event.preventDefault();
			const laneKey = lane.dataset['lane'] ?? '';
			this.host.onMoveCard(rowIndex, boardCol.index, laneKey);
		});
	}
}

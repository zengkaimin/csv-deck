import type { Component } from 'obsidian';
import { Platform, setIcon } from 'obsidian';

import { formatFieldsShown, t } from '../i18n.ts';
import type { Column } from './viewModel.ts';

/**
 * Airtable-style "Hide fields" popover (and bottom sheet on phones).
 *
 * Stays open while toggling multiple columns so narrowing a wide CSV takes a
 * few clicks instead of re-opening a menu for every field.
 */

export interface FieldPickerHost {
	readonly component: Component;
	onToggleColumn(key: string): void;
	onShowAll(): void;
	onHideAll(): void;
}

export class FieldPicker {
	private readonly root: HTMLElement;
	private readonly host: FieldPickerHost;
	private backdropEl: HTMLElement | null = null;
	private el: HTMLElement | null = null;
	private searchEl: HTMLInputElement | null = null;
	private listEl: HTMLElement | null = null;
	private countEl: HTMLElement | null = null;
	private query = '';
	private columns: readonly Column[] = [];
	private hidden = new Set<string>();
	private anchorEl: HTMLElement | null = null;

	private readonly onDocPointerDown = (event: PointerEvent): void => {
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (!target || !this.el) return;
		if (this.el.contains(target) || this.anchorEl?.contains(target)) return;
		this.close();
	};

	private readonly onDocKeyDown = (event: KeyboardEvent): void => {
		if (event.key !== 'Escape' || !this.el) return;
		event.preventDefault();
		event.stopPropagation();
		this.close();
	};

	constructor(root: HTMLElement, host: FieldPickerHost) {
		this.root = root;
		this.host = host;
	}

	get isOpen(): boolean {
		return this.el !== null;
	}

	toggle(anchor: HTMLElement, columns: readonly Column[], hidden: readonly string[]): void {
		if (this.el) {
			this.close();
			return;
		}
		this.open(anchor, columns, hidden);
	}

	open(anchor: HTMLElement, columns: readonly Column[], hidden: readonly string[]): void {
		this.close();
		this.anchorEl = anchor;
		this.columns = columns;
		this.hidden = new Set(hidden);
		this.query = '';

		if (Platform.isMobile) {
			const backdrop = this.root.createDiv({ cls: 'csv-deck-popover-backdrop' });
			backdrop.addEventListener('click', () => this.close());
			this.backdropEl = backdrop;
		}

		const pop = this.root.createDiv({ cls: 'csv-deck-popover' });
		this.el = pop;

		if (Platform.isMobile) {
			const handle = pop.createDiv({ cls: 'csv-deck-sheet-handle' });
			handle.createSpan({ cls: 'csv-deck-sheet-pill' });
		}

		const header = pop.createDiv({ cls: 'csv-deck-popover-header' });
		header.createSpan({ cls: 'csv-deck-popover-title', text: t('fields') });
		this.countEl = header.createSpan({ cls: 'csv-deck-popover-count' });
		if (Platform.isMobile) {
			const closeBtn = header.createEl('button', {
				cls: 'clickable-icon csv-deck-popover-close',
				attr: { type: 'button', 'aria-label': t('close') },
			});
			setIcon(closeBtn, 'lucide-x');
			closeBtn.addEventListener('click', () => this.close());
		}

		const search = pop.createEl('input', {
			cls: 'csv-deck-popover-search',
			attr: { type: 'search', placeholder: t('findField') },
		});
		this.searchEl = search;
		search.addEventListener('input', () => {
			this.query = search.value;
			this.renderList();
		});

		this.listEl = pop.createDiv({ cls: 'csv-deck-popover-list' });
		this.renderList();

		const footer = pop.createDiv({ cls: 'csv-deck-popover-footer' });
		const hideAll = footer.createEl('button', {
			cls: 'csv-deck-popover-action',
			text: t('hideAll'),
			attr: { type: 'button' },
		});
		hideAll.addEventListener('click', () => this.host.onHideAll());

		const showAll = footer.createEl('button', {
			cls: 'csv-deck-popover-action',
			text: t('showAll'),
			attr: { type: 'button' },
		});
		showAll.addEventListener('click', () => this.host.onShowAll());

		if (!Platform.isMobile) {
			this.position(anchor);
			search.focus();
		}

		document.addEventListener('pointerdown', this.onDocPointerDown, true);
		document.addEventListener('keydown', this.onDocKeyDown, true);
	}

	sync(columns: readonly Column[], hidden: readonly string[]): void {
		if (!this.el) return;
		this.columns = columns;
		this.hidden = new Set(hidden);
		this.renderList();
	}

	close(): void {
		if (!this.el) return;
		document.removeEventListener('pointerdown', this.onDocPointerDown, true);
		document.removeEventListener('keydown', this.onDocKeyDown, true);
		this.backdropEl?.remove();
		this.backdropEl = null;
		this.el.remove();
		this.el = null;
		this.searchEl = null;
		this.listEl = null;
		this.countEl = null;
		this.anchorEl = null;
	}

	private position(anchor: HTMLElement): void {
		if (!this.el) return;
		const rootRect = this.root.getBoundingClientRect();
		const anchorRect = anchor.getBoundingClientRect();
		const width = Math.min(268, Math.max(210, rootRect.width - 16));
		const left = Math.max(8, Math.min(anchorRect.left - rootRect.left, rootRect.width - width - 8));
		const top = Math.max(8, anchorRect.bottom - rootRect.top + 6);
		this.el.setCssProps({
			left: `${Math.round(left)}px`,
			top: `${Math.round(top)}px`,
			width: `${Math.round(width)}px`,
		});
	}

	private renderList(): void {
		const list = this.listEl;
		if (!list) return;
		list.empty();

		const visibleCount = this.columns.filter((column) => !this.hidden.has(column.key)).length;
		if (this.countEl) {
			this.countEl.setText(formatFieldsShown(visibleCount, this.columns.length));
		}

		const needle = this.query.trim().toLowerCase();
		const matching = this.columns.filter((column) => {
			if (!needle) return true;
			const label = column.name || `Column ${column.index + 1}`;
			return label.toLowerCase().includes(needle);
		});

		if (matching.length === 0) {
			list.createDiv({ cls: 'csv-deck-popover-empty', text: t('noMatchingFields') });
			return;
		}

		for (const column of matching) {
			const visible = !this.hidden.has(column.key);
			const row = list.createEl('label', { cls: 'csv-deck-popover-item' });
			const checkbox = row.createEl('input', {
				cls: 'csv-deck-popover-check',
				attr: { type: 'checkbox' },
			});
			checkbox.checked = visible;
			checkbox.addEventListener('change', () => {
				this.host.onToggleColumn(column.key);
			});

			if (column.computed) {
				const mark = row.createSpan({ cls: 'csv-deck-popover-mark' });
				setIcon(mark, 'lucide-calculator');
			}

			const name = row.createSpan({
				cls: 'csv-deck-popover-name',
				text: column.name || `Column ${column.index + 1}`,
			});
			if (!column.name) name.addClass('is-unnamed');
		}
	}
}

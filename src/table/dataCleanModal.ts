import type { App } from 'obsidian';
import { Modal, Setting } from 'obsidian';

import { columnLabel, formatDedupeSummary, t } from '../i18n.ts';
import type { BatchPreview } from './batchPreview.ts';
import { findDuplicateRows } from './dataCleanModel.ts';
import { preventRepeatedSubmit } from './dom.ts';
import type { FieldFormat } from './richFields.ts';
import { parseMultiSelect, resolveOptionTone, toggleMultiSelectValue } from './richFields.ts';
import type { Column } from './viewModel.ts';

/**
 * Modals for CSV data hygiene:
 * - Remove duplicate rows (live duplicate preview, column/full-row, first/last keep)
 * - Bulk edit selected rows across one chosen column
 */

export interface DedupeModalOptions {
	preview: BatchPreview;
	review: () => ReturnType<BatchPreview['review']>;
	initialColumnIndex?: number | 'all';
}

export function promptDedupeRows(app: App, options: DedupeModalOptions): Promise<number[] | null> {
	return new Promise((resolve) => {
		new DedupeModal(app, options, resolve).open();
	});
}

class DedupeModal extends Modal {
	private readonly options: DedupeModalOptions;
	private readonly resolve: (rowsToDelete: number[] | null) => void;
	private columnChoice: number | 'all';
	private keep: 'first' | 'last' = 'first';
	private filteredOnly: boolean;
	private ignoreCaseAndSpace = true;
	private summaryEl: HTMLElement | null = null;
	private filteredOption: HTMLOptionElement | null = null;
	private confirmBtn: HTMLButtonElement | null = null;
	private currentMatches: number[] = [];
	private settled = false;

	constructor(app: App, options: DedupeModalOptions, resolve: (rowsToDelete: number[] | null) => void) {
		super(app);
		this.options = options;
		this.resolve = resolve;
		this.columnChoice = options.initialColumnIndex ?? 'all';
		this.filteredOnly = options.preview.source.isFiltered;
	}

	override onOpen(): void {
		this.titleEl.setText(t('dedupeTitle'));
		this.contentEl.addClass('csv-deck-clean-modal');

		const editableCols = this.options.preview.source.columns.filter((col) => !col.computed);

		new Setting(this.contentEl).setName(t('dedupeByColumn')).addDropdown((dd) => {
			dd.addOption('all', t('dedupeEntireRow'));
			for (const col of editableCols) {
				dd.addOption(String(col.index), columnLabel(col));
			}
			dd.setValue(this.columnChoice === 'all' ? 'all' : String(this.columnChoice));
			dd.onChange((val) => {
				this.columnChoice = val === 'all' ? 'all' : Number(val);
				this.recompute();
			});
		});

		new Setting(this.contentEl).setName(t('dedupeKeep')).addDropdown((dd) => {
			dd.addOption('first', t('dedupeKeepFirst'));
			dd.addOption('last', t('dedupeKeepLast'));
			dd.setValue(this.keep);
			dd.onChange((val) => {
				this.keep = val === 'last' ? 'last' : 'first';
				this.recompute();
			});
		});

		if (this.options.preview.source.isFiltered) {
			new Setting(this.contentEl).setName(t('dedupeScope')).addDropdown((dd) => {
				dd.addOption('filtered', t('dedupeScopeFiltered'));
				this.filteredOption = dd.selectEl.querySelector('option[value="filtered"]');
				dd.addOption('all', t('dedupeScopeAll'));
				dd.setValue(this.filteredOnly ? 'filtered' : 'all');
				dd.onChange((val) => {
					this.filteredOnly = val === 'filtered';
					this.recompute();
				});
			});
		}

		new Setting(this.contentEl).setName(t('dedupeIgnoreCase')).addToggle((toggle) => {
			toggle.setValue(this.ignoreCaseAndSpace);
			toggle.onChange((val) => {
				this.ignoreCaseAndSpace = val;
				this.recompute();
			});
		});

		this.summaryEl = this.contentEl.createDiv({ cls: 'csv-deck-find-replace-summary', attr: { role: 'status' } });

		new Setting(this.contentEl)
			.addButton((btn) =>
				btn.setButtonText(t('cancel')).onClick(() => {
					this.close();
				}),
			)
			.addButton((btn) => {
				btn.setButtonText(t('dedupeCta')).setWarning().onClick(event => {
					if (event.detail > 1 || this.currentMatches.length === 0) return;
					const status = this.options.review();
					if (status === 'abort') return this.close();
					if (status === 'refresh') {
						this.recompute();
						this.summaryEl?.createDiv({ cls: 'csv-deck-batch-review', text: t('reviewBatch') });
						return;
					}
					this.settled = true;
					this.resolve(this.currentMatches);
					this.close();
				});
				this.confirmBtn = btn.buttonEl;
				preventRepeatedSubmit(this.confirmBtn);
			});

		this.recompute();
	}

	private recompute(): void {
		const { doc, filteredRows } = this.options.preview.source;
		this.filteredOption?.setText(`${t('dedupeScopeFiltered')} (${filteredRows.length})`);
		this.currentMatches = findDuplicateRows(doc, {
			columnIndex: this.columnChoice,
			keep: this.keep,
			ignoreCaseAndSpace: this.ignoreCaseAndSpace,
			rows: this.filteredOnly ? filteredRows : undefined,
		});
		const count = this.currentMatches.length;
		if (this.summaryEl) {
			this.summaryEl.setText(formatDedupeSummary(count));
			this.summaryEl.toggleClass('has-matches', count > 0);
			this.summaryEl.toggleClass('is-empty', count === 0);
		}
		if (this.confirmBtn) this.confirmBtn.disabled = count === 0;
	}

	override onClose(): void {
		this.contentEl.empty();
		if (!this.settled) this.resolve(null);
	}
}

// ------------------------------------------------------------ bulk edit modal

export interface BulkEditModalOptions {
	columns: readonly Column[];
	rowCount: number;
	initialColumnIndex?: number | null;
	pillKeys: ReadonlySet<string>;
	optionsByKey: Record<string, readonly string[]>;
	multiSelectOptionsByKey: Record<string, readonly string[]>;
	fieldFormats: Readonly<Record<string, FieldFormat>>;
	optionColors: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

export interface BulkEditResult {
	column: Column;
	value: string;
}

export function promptBulkEdit(app: App, options: BulkEditModalOptions): Promise<BulkEditResult | null> {
	return new Promise((resolve) => {
		new BulkEditModal(app, options, resolve).open();
	});
}

class BulkEditModal extends Modal {
	private readonly options: BulkEditModalOptions;
	private readonly resolve: (result: BulkEditResult | null) => void;
	private readonly editableCols: Column[];
	private selectedCol: Column | null;
	private value = '';
	private inputEl: HTMLInputElement | null = null;
	private chipsHostEl: HTMLElement | null = null;
	private settled = false;

	constructor(app: App, options: BulkEditModalOptions, resolve: (result: BulkEditResult | null) => void) {
		super(app);
		this.options = options;
		this.resolve = resolve;
		this.editableCols = options.columns.filter((col) => !col.computed);
		this.selectedCol =
			this.editableCols.find((col) => col.index === options.initialColumnIndex) ??
			this.editableCols[0] ??
			null;
	}

	override onOpen(): void {
		this.titleEl.setText(`${t('bulkEditTitle')} (${this.options.rowCount})`);
		this.contentEl.addClass('csv-deck-clean-modal', 'csv-deck-create-modal');

		if (!this.selectedCol) {
			this.close();
			return;
		}

		new Setting(this.contentEl).setName(t('bulkEditColumn')).addDropdown((dd) => {
			for (const col of this.editableCols) {
				dd.addOption(String(col.index), columnLabel(col));
			}
			if (this.selectedCol) dd.setValue(String(this.selectedCol.index));
			dd.onChange((val) => {
				const idx = Number(val);
				this.selectedCol = this.editableCols.find((col) => col.index === idx) ?? null;
				this.renderChips();
			});
		});

		new Setting(this.contentEl).setName(t('bulkEditValue')).addText((text) => {
			text.setPlaceholder(t('emptyPlaceholder'));
			text.onChange((val) => {
				this.value = val;
				this.syncChipSelection();
			});
			this.inputEl = text.inputEl;
			text.inputEl.addEventListener('keydown', (event) => {
				if (event.key === 'Enter' && !event.isComposing) {
					event.preventDefault();
					this.submit();
				}
			});
		});

		this.chipsHostEl = this.contentEl.createDiv({ cls: 'csv-deck-bulk-chips' });
		this.renderChips();

		new Setting(this.contentEl)
			.addButton((btn) => btn.setButtonText(t('cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('bulkEditCta'))
					.setCta()
					.onClick(() => this.submit()),
			);

		this.inputEl?.focus();
	}

	private renderChips(): void {
		const host = this.chipsHostEl;
		const col = this.selectedCol;
		if (!host || !col) return;
		host.empty();

		const format = this.options.fieldFormats[col.key];
		const colColors = this.options.optionColors[col.key];
		const isMulti = format?.kind === 'multiSelect';
		const list = isMulti
			? this.options.multiSelectOptionsByKey[col.key] ?? []
			: this.options.pillKeys.has(col.key)
				? this.options.optionsByKey[col.key] ?? []
				: [];

		if (list.length === 0) {
			host.addClass('is-hidden');
			return;
		}
		host.removeClass('is-hidden');
		const pills = host.createDiv({ cls: 'csv-deck-create-pills' });
		for (const option of list.slice(0, 16)) {
			const chip = pills.createEl('button', {
				cls: `csv-deck-pill csv-deck-create-pill-btn is-tone-${resolveOptionTone(option, colColors)}`,
				text: option,
				attr: { type: 'button' },
			});
			chip.dataset['opt'] = option;
			chip.addEventListener('click', () => {
				this.value = isMulti ? toggleMultiSelectValue(this.value, option) : option;
				if (this.inputEl) this.inputEl.value = this.value;
				this.syncChipSelection();
			});
		}
		this.syncChipSelection();
	}

	private syncChipSelection(): void {
		const host = this.chipsHostEl;
		const col = this.selectedCol;
		if (!host || !col) return;
		const isMulti = this.options.fieldFormats[col.key]?.kind === 'multiSelect';
		const activeSet = isMulti
			? new Set(parseMultiSelect(this.value).map((item) => item.toLowerCase()))
			: new Set([this.value.trim().toLowerCase()]);
		for (const chip of Array.from(host.querySelectorAll<HTMLElement>('.csv-deck-create-pill-btn'))) {
			const opt = chip.dataset['opt'] ?? '';
			chip.toggleClass('is-selected', opt !== '' && activeSet.has(opt.toLowerCase()));
		}
	}

	private submit(): void {
		if (!this.selectedCol) return;
		this.settled = true;
		this.resolve({ column: this.selectedCol, value: this.value });
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
		if (!this.settled) this.resolve(null);
	}
}

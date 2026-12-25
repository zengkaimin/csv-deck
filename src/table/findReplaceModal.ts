import type { App } from 'obsidian';
import { Modal, Setting } from 'obsidian';

import { columnLabel, formatFindMatches, t } from '../i18n.ts';
import type { BatchPreview } from './batchPreview.ts';
import { preventRepeatedSubmit } from './dom.ts';
import type { FindReplacePlan } from './findReplaceModel.ts';
import { planFindReplace } from './findReplaceModel.ts';
import type { CellWrite } from './range.ts';
import type { Column } from './viewModel.ts';

export type { FindReplacePlan, FindReplaceQuery } from './findReplaceModel.ts';
export { planFindReplace } from './findReplaceModel.ts';

export interface FindReplaceModalOptions {
	preview: BatchPreview;
	review: () => ReturnType<BatchPreview['review']>;
	initialColumnIndex?: number | null;
	initialFind?: string;
}

export interface FindReplaceResult {
	writes: CellWrite[];
	matchCount: number;
	cellCount: number;
}

export function promptFindReplace(app: App, options: FindReplaceModalOptions): Promise<FindReplaceResult | null> {
	return new Promise((resolve) => {
		new FindReplaceModal(app, options, resolve).open();
	});
}

class FindReplaceModal extends Modal {
	private readonly options: FindReplaceModalOptions;
	private readonly resolve: (result: FindReplaceResult | null) => void;
	private readonly editableColumns: readonly Column[];

	private findText: string;
	private replaceText = '';
	private columnIndex: number | null;
	private caseSensitive = false;
	private filteredOnly: boolean;
	private findInputEl: HTMLInputElement | null = null;
	private summaryEl: HTMLElement | null = null;
	private replaceBtn: HTMLButtonElement | null = null;
	private result: FindReplaceResult | null = null;

	constructor(
		app: App,
		options: FindReplaceModalOptions,
		resolve: (result: FindReplaceResult | null) => void,
	) {
		super(app);
		this.options = options;
		this.resolve = resolve;
		this.editableColumns = options.preview.source.columns.filter((col) => !col.computed);
		this.findText = options.initialFind ?? '';
		this.columnIndex =
			options.initialColumnIndex !== undefined &&
			options.initialColumnIndex !== null &&
			this.editableColumns.some((col) => col.index === options.initialColumnIndex)
				? options.initialColumnIndex
				: null;
		this.filteredOnly = options.preview.source.isFiltered;
	}

	override onOpen(): void {
		this.titleEl.setText(t('findAndReplaceTitle'));
		this.contentEl.addClass('csv-deck-find-replace-modal');

		const findSetting = new Setting(this.contentEl).setName(t('findLabel')).addText((text) => {
			text
				.setPlaceholder(t('findPlaceholder'))
				.setValue(this.findText)
				.onChange((value) => {
					this.findText = value;
					this.updatePreview();
				});
			this.findInputEl = text.inputEl;
			this.bindSubmit(text.inputEl);
		});
		findSetting.controlEl.addClass('csv-deck-prompt-control');

		const replaceSetting = new Setting(this.contentEl).setName(t('replaceLabel')).addText((text) => {
			text
				.setPlaceholder(t('replacePlaceholder'))
				.setValue(this.replaceText)
				.onChange((value) => {
					this.replaceText = value;
				});
			this.bindSubmit(text.inputEl);
		});
		replaceSetting.controlEl.addClass('csv-deck-prompt-control');

		new Setting(this.contentEl).setName(t('scopeColumnLabel')).addDropdown((dropdown) => {
			dropdown.addOption('', t('allColumnsOption'));
			for (const column of this.editableColumns) {
				dropdown.addOption(String(column.index), columnLabel(column));
			}
			dropdown.setValue(this.columnIndex === null ? '' : String(this.columnIndex));
			dropdown.onChange((value) => {
				this.columnIndex = value === '' ? null : Number(value);
				this.updatePreview();
			});
		});

		new Setting(this.contentEl).setName(t('caseSensitiveLabel')).addToggle((toggle) => {
			toggle.setValue(this.caseSensitive).onChange((value) => {
				this.caseSensitive = value;
				this.updatePreview();
			});
		});

		if (this.options.preview.source.isFiltered) {
			new Setting(this.contentEl).setName(t('filteredOnlyLabel')).addToggle((toggle) => {
				toggle.setValue(this.filteredOnly).onChange((value) => {
					this.filteredOnly = value;
					this.updatePreview();
				});
			});
		}

		this.summaryEl = this.contentEl.createDiv({ cls: 'csv-deck-find-replace-summary', attr: { role: 'status' } });

		new Setting(this.contentEl)
			.addButton((button) =>
				button.setButtonText(t('cancel')).onClick(() => {
					this.close();
				}),
			)
			.addButton((button) => {
				button
					.setButtonText(t('replaceAllCta'))
					.setCta()
					.onClick(event => { if (event.detail <= 1) this.submit(); });
				this.replaceBtn = button.buttonEl;
				preventRepeatedSubmit(this.replaceBtn);
			});

		this.updatePreview();
		if (this.findInputEl) {
			this.findInputEl.focus();
			this.findInputEl.select();
		}
	}

	private currentPlan(): FindReplacePlan {
		const { source } = this.options.preview;
		return planFindReplace(source.doc, {
			find: this.findText,
			replace: this.replaceText,
			columnIndex: this.columnIndex,
			caseSensitive: this.caseSensitive,
			rows: this.filteredOnly ? source.filteredRows : this.options.preview.allRows,
			editableColumns: this.editableColumns.map((col) => col.index),
		});
	}

	private updatePreview(): void {
		const el = this.summaryEl;
		if (!el) return;
		if (!this.findText) {
			el.setText(t('enterFindText'));
			el.removeClass('has-matches', 'is-empty');
			if (this.replaceBtn) this.replaceBtn.disabled = true;
			return;
		}
		const plan = this.currentPlan();
		if (plan.matchCount === 0) {
			el.setText(t('noMatchesFound'));
			el.removeClass('has-matches');
			el.addClass('is-empty');
			if (this.replaceBtn) this.replaceBtn.disabled = true;
			return;
		}
		el.setText(formatFindMatches(plan.matchCount, plan.cellCount));
		el.removeClass('is-empty');
		el.addClass('has-matches');
		if (this.replaceBtn) this.replaceBtn.disabled = false;
	}

	private bindSubmit(input: HTMLInputElement): void {
		input.addEventListener('keydown', (event) => {
			if (!event.isComposing && !event.repeat && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				this.submit();
			}
		});
	}

	private submit(): void {
		if (!this.findText) return;
		const status = this.options.review();
		if (status === 'abort') return this.close();
		if (status === 'refresh') {
			this.updatePreview();
			this.summaryEl?.createDiv({ cls: 'csv-deck-batch-review', text: t('reviewBatch') });
			return;
		}
		const plan = this.currentPlan();
		if (plan.matchCount === 0) return;
		this.result = plan;
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
		this.resolve(this.result);
	}
}

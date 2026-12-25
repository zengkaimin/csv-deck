import type { App } from 'obsidian';
import { Modal, Setting } from 'obsidian';

import { columnLabel, columnTypeLabel, t } from '../i18n.ts';
import { parseBoolean } from '../csv/types.ts';
import { autoSize } from './dom.ts';
import { toggleBooleanText } from './inspectorModel.ts';
import type { FieldFormat } from './richFields.ts';
import { parseMultiSelect, parseProgress, resolveOptionTone, toggleMultiSelectValue } from './richFields.ts';
import { renderRichValue } from './richRender.ts';
import type { Column } from './viewModel.ts';

/**
 * Vertical card form for adding a new row to the CSV.
 *
 * Much faster than tabbing across a wide spreadsheet or typing into tiny
 * mobile cells: shows every editable column stacked cleanly, with live colour
 * pill suggestions and checkboxes derived from the CSV itself.
 */

export interface CreateRowOptions {
	columns: readonly Column[];
	pillKeys: ReadonlySet<string>;
	/** Existing distinct values per column key, for quick 1-tap pill selection. */
	optionsByKey: Record<string, readonly string[]>;
	/** Existing distinct tag values per multi-select column key. */
	multiSelectOptionsByKey?: Record<string, readonly string[]>;
	/** Rich field formats keyed by columnKey. */
	fieldFormats?: Readonly<Record<string, FieldFormat>>;
	/** Pinned semantic option colours keyed by columnKey -> lowercase option -> tone. */
	optionColors?: Readonly<Record<string, Readonly<Record<string, number>>>>;
	/** Optional pre-filled values keyed by column index (e.g., from a Kanban lane). */
	initial?: Record<number, string>;
	/** Leave the form open for copying if a sync has changed its columns. */
	canSubmit: () => boolean;
}

/** Resolves with a map of `columnIndex -> value`, or null if cancelled. */
export function promptCreateRow(app: App, options: CreateRowOptions): Promise<Record<number, string> | null> {
	return new Promise((resolve) => {
		new CreateRowModal(app, options, resolve).open();
	});
}

class CreateRowModal extends Modal {
	private readonly options: CreateRowOptions;
	private readonly resolve: (values: Record<number, string> | null) => void;
	private readonly values: Record<number, string> = {};
	private submitted = false;

	constructor(
		app: App,
		options: CreateRowOptions,
		resolve: (values: Record<number, string> | null) => void,
	) {
		super(app);
		this.options = options;
		this.resolve = resolve;
		for (const column of options.columns) {
			if (column.computed) continue;
			this.values[column.index] = options.initial?.[column.index] ?? '';
		}
	}

	override onOpen(): void {
		this.titleEl.setText(t('newRowTitle'));
		this.contentEl.addClass('csv-deck-create-modal');

		const list = this.contentEl.createDiv({ cls: 'csv-deck-create-list' });
		const editable = this.options.columns.filter((column) => !column.computed);
		let firstFocusable: HTMLElement | null = null;

		for (const column of editable) {
			const fieldEl = list.createDiv({ cls: 'csv-deck-create-field' });
			const head = fieldEl.createDiv({ cls: 'csv-deck-create-field-head' });
			const label = head.createSpan({
				cls: 'csv-deck-create-field-name',
				text: columnLabel(column),
			});
			if (!column.name) label.addClass('is-unnamed');
			if (column.type !== 'text') {
				head.createSpan({ cls: 'csv-deck-card-badge', text: columnTypeLabel(column.type) });
			}

			const current = this.values[column.index] ?? '';
			const isPill = this.options.pillKeys.has(column.key);
			const pillOptions = this.options.optionsByKey[column.key] ?? [];
			const format = this.options.fieldFormats?.[column.key];
			const colColors = this.options.optionColors?.[column.key];

			if (format?.kind === 'rating') {
				const starHost = fieldEl.createDiv({ cls: 'csv-deck-create-rating' });
				const renderStars = (val: string) => {
					starHost.empty();
					renderRichValue(starHost, val, format, {
						interactive: true,
						onRate: (next) => {
							this.values[column.index] = next;
							renderStars(next);
						},
					});
				};
				renderStars(current);
				continue;
			}

			if (format?.kind === 'progress') {
				const pct = parseProgress(current) ?? 0;
				const row = fieldEl.createDiv({ cls: 'csv-deck-card-progress-editor' });
				const slider = row.createEl('input', {
					cls: 'csv-deck-card-progress-slider',
					attr: { type: 'range', min: '0', max: '100', step: '5', 'aria-label': columnLabel(column) },
				});
				slider.value = String(pct);
				const readout = row.createSpan({ cls: 'csv-deck-card-progress-pct', text: current ? `${pct}%` : '—' });
				slider.addEventListener('input', () => {
					const next = `${slider.value}%`;
					this.values[column.index] = next;
					readout.setText(next);
				});
				if (!firstFocusable) firstFocusable = slider;
				continue;
			}

			if (column.type === 'boolean') {
				const row = fieldEl.createDiv({ cls: 'csv-deck-card-bool-row' });
				const checkbox = row.createEl('input', {
					cls: 'csv-deck-card-checkbox',
					attr: { type: 'checkbox', 'aria-label': columnLabel(column) },
				});
				checkbox.checked = parseBoolean(current) === true;

				const input = row.createEl('input', {
					cls: 'csv-deck-create-input',
					attr: { type: 'text', placeholder: t('emptyPlaceholder'), 'aria-label': columnLabel(column) },
				});
				input.value = current;

				checkbox.addEventListener('change', () => {
					const next = toggleBooleanText(input.value, checkbox.checked);
					input.value = next;
					this.values[column.index] = next;
				});
				input.addEventListener('input', () => {
					this.values[column.index] = input.value;
					checkbox.checked = parseBoolean(input.value) === true;
				});
				this.bindSubmitShortcut(input);
				if (!firstFocusable) firstFocusable = input;
				continue;
			}

			const input = fieldEl.createEl('textarea', {
				cls: 'csv-deck-create-textarea',
				attr: { rows: '1', spellcheck: 'false', placeholder: t('emptyPlaceholder'), 'aria-label': columnLabel(column) },
			});
			input.value = current;
			autoSize(input);
			input.addEventListener('input', () => {
				this.values[column.index] = input.value;
				autoSize(input);
			});
			this.bindSubmitShortcut(input);
			if (!firstFocusable) firstFocusable = input;

			if (format?.kind === 'multiSelect') {
				const tagOptions = this.options.multiSelectOptionsByKey?.[column.key] ?? [];
				if (tagOptions.length > 0) {
					const chips = fieldEl.createDiv({ cls: 'csv-deck-create-pills' });
					const syncSelected = () => {
						const activeSet = new Set(parseMultiSelect(this.values[column.index] ?? '').map((v) => v.toLowerCase()));
						for (const btn of Array.from(chips.querySelectorAll<HTMLElement>('.csv-deck-create-pill-btn'))) {
							const opt = btn.dataset['opt'] ?? '';
							btn.toggleClass('is-selected', activeSet.has(opt.toLowerCase()));
						}
					};
					for (const option of tagOptions.slice(0, 16)) {
						const chip = chips.createEl('button', {
							cls: `csv-deck-pill csv-deck-create-pill-btn is-tone-${resolveOptionTone(option, colColors)}`,
							text: option,
							attr: { type: 'button' },
						});
						chip.dataset['opt'] = option;
						chip.addEventListener('click', () => {
							const next = toggleMultiSelectValue(this.values[column.index] ?? '', option);
							this.values[column.index] = next;
							input.value = next;
							autoSize(input);
							syncSelected();
						});
					}
					syncSelected();
					input.addEventListener('input', syncSelected);
				}
			} else if (isPill && pillOptions.length > 0) {
				const chips = fieldEl.createDiv({ cls: 'csv-deck-create-pills' });
				for (const option of pillOptions.slice(0, 14)) {
					const chip = chips.createEl('button', {
						cls: `csv-deck-pill csv-deck-create-pill-btn is-tone-${resolveOptionTone(option, colColors)}`,
						text: option,
						attr: { type: 'button' },
					});
					chip.toggleClass('is-selected', option === current);
					chip.addEventListener('click', () => {
						this.values[column.index] = option;
						input.value = option;
						autoSize(input);
						for (const sibling of Array.from(chips.querySelectorAll('.csv-deck-create-pill-btn'))) {
							sibling.toggleClass('is-selected', sibling === chip);
						}
					});
				}
			}
		}

		new Setting(this.contentEl)
			.addButton((button) =>
				button.setButtonText(t('cancel')).onClick(() => {
					this.close();
				}),
			)
			.addButton((button) =>
				button
					.setButtonText(t('addRowCta'))
					.setCta()
					.onClick(() => {
						this.submit();
					}),
			);

		firstFocusable?.focus();
	}

	private bindSubmitShortcut(el: HTMLElement): void {
		el.addEventListener('keydown', (event) => {
			if (!event.isComposing && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				this.submit();
			}
		});
	}

	private submit(): void {
		if (!this.options.canSubmit()) return;
		this.submitted = true;
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
		this.resolve(this.submitted ? this.values : null);
	}
}

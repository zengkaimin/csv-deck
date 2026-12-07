import type { App } from 'obsidian';
import { Modal, Setting } from 'obsidian';

import { columnTypeLabel, t } from '../i18n.ts';
import { parseBoolean } from '../csv/types.ts';
import { toggleBooleanText } from './inspectorModel.ts';
import { pillTone } from './viewHelpers.ts';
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
	/** Optional pre-filled values keyed by column index (e.g., from a Kanban lane). */
	initial?: Record<number, string>;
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
				text: column.name || `Column ${column.index + 1}`,
			});
			if (!column.name) label.addClass('is-unnamed');
			if (column.type !== 'text') {
				head.createSpan({ cls: 'csv-deck-card-badge', text: columnTypeLabel(column.type) });
			}

			const current = this.values[column.index] ?? '';
			const isPill = this.options.pillKeys.has(column.key);
			const pillOptions = this.options.optionsByKey[column.key] ?? [];

			if (column.type === 'boolean') {
				const row = fieldEl.createDiv({ cls: 'csv-deck-card-bool-row' });
				const checkbox = row.createEl('input', {
					cls: 'csv-deck-card-checkbox',
					attr: { type: 'checkbox' },
				});
				checkbox.checked = parseBoolean(current) === true;

				const input = row.createEl('input', {
					cls: 'csv-deck-create-input',
					attr: { type: 'text', placeholder: t('emptyPlaceholder') },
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
				attr: { rows: '1', spellcheck: 'false', placeholder: t('emptyPlaceholder') },
			});
			input.value = current;
			autoSize(input);
			input.addEventListener('input', () => {
				this.values[column.index] = input.value;
				autoSize(input);
			});
			this.bindSubmitShortcut(input);
			if (!firstFocusable) firstFocusable = input;

			if (isPill && pillOptions.length > 0) {
				const chips = fieldEl.createDiv({ cls: 'csv-deck-create-pills' });
				for (const option of pillOptions.slice(0, 14)) {
					const chip = chips.createEl('button', {
						cls: `csv-deck-pill csv-deck-create-pill-btn is-tone-${pillTone(option)}`,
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
			if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
				event.preventDefault();
				this.submit();
			}
		});
	}

	private submit(): void {
		this.submitted = true;
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
		this.resolve(this.submitted ? this.values : null);
	}
}

function autoSize(textarea: HTMLTextAreaElement): void {
	textarea.setCssProps({ height: 'auto' });
	const height = textarea.scrollHeight;
	if (height > 0) textarea.setCssProps({ height: `${height}px` });
}

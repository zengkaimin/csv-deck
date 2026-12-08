import type { App } from 'obsidian';
import { Modal, Setting, setIcon } from 'obsidian';

import type { MessageKey } from '../i18n.ts';
import { t } from '../i18n.ts';
import { ICONS } from '../icons.ts';
import type { FilterOperator } from './filterBuilderModel.ts';
import { FILTER_OPERATORS, operatorNeedsValue } from './filterBuilderModel.ts';
import type { ConditionalRule } from './richFields.ts';
import { PILL_TONES } from './viewHelpers.ts';
import type { Column } from './viewModel.ts';

/**
 * Modal for configuring conditional cell/row highlighting rules.
 *
 * Rules are stored purely in `data.json` and evaluated live against visible
 * cells without ever altering the CSV file.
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

const TONE_LABELS: readonly MessageKey[] = [
	'toneAccent',
	'toneGreen',
	'toneAmber',
	'tonePurple',
	'tonePink',
	'toneCyan',
	'toneSlate',
	'toneRed',
];

export function openConditionalRulesModal(
	app: App,
	columns: readonly Column[],
	rules: readonly ConditionalRule[],
	onSave: (nextRules: ConditionalRule[]) => void,
): void {
	new ConditionalRulesModal(app, columns, rules, onSave).open();
}

class ConditionalRulesModal extends Modal {
	private readonly columns: readonly Column[];
	private readonly onSave: (nextRules: ConditionalRule[]) => void;
	private drafts: ConditionalRule[];
	private listEl: HTMLElement | null = null;

	constructor(
		app: App,
		columns: readonly Column[],
		rules: readonly ConditionalRule[],
		onSave: (nextRules: ConditionalRule[]) => void,
	) {
		super(app);
		this.columns = columns;
		this.onSave = onSave;
		this.drafts = rules.map((rule) => ({ ...rule }));
	}

	override onOpen(): void {
		this.titleEl.setText(t('conditionalRulesTitle'));
		this.contentEl.addClass('csv-deck-rules-modal');

		this.listEl = this.contentEl.createDiv({ cls: 'csv-deck-rules-list' });
		this.renderList();

		const addBar = this.contentEl.createDiv({ cls: 'csv-deck-rules-add-bar' });
		const addBtn = addBar.createEl('button', {
			cls: 'csv-deck-rules-add-btn',
			attr: { type: 'button' },
		});
		const addIcon = addBtn.createSpan({ cls: 'csv-deck-filter-add-icon' });
		setIcon(addIcon, ICONS.plus);
		addBtn.createSpan({ text: t('addRule') });
		addBtn.disabled = this.columns.length === 0;
		addBtn.addEventListener('click', () => this.addRule());

		new Setting(this.contentEl)
			.addButton((button) =>
				button.setButtonText(t('cancel')).onClick(() => {
					this.close();
				}),
			)
			.addButton((button) =>
				button
					.setButtonText(t('save'))
					.setCta()
					.onClick(() => {
						const cleaned = this.drafts.filter(
							(rule) => !operatorNeedsValue(rule.operator) || rule.value.trim() !== '',
						);
						this.onSave(cleaned);
						this.close();
					}),
			);
	}

	private addRule(): void {
		const firstCol = this.columns[0];
		if (!firstCol) return;
		this.drafts.push({
			id: Math.random().toString(36).slice(2, 10),
			columnKey: firstCol.key,
			operator: 'contains',
			value: '',
			tone: this.drafts.length % PILL_TONES,
			scope: 'cell',
		});
		this.renderList();
		const lastInput = this.listEl?.querySelector<HTMLInputElement>('.csv-deck-rule-card:last-child input');
		lastInput?.focus();
	}

	private renderList(): void {
		const list = this.listEl;
		if (!list) return;
		list.empty();

		if (this.drafts.length === 0) {
			list.createDiv({ cls: 'csv-deck-popover-empty', text: t('noRulesYet') });
			return;
		}

		for (const rule of this.drafts) {
			const card = list.createDiv({ cls: 'csv-deck-rule-card' });

			const topRow = card.createDiv({ cls: 'csv-deck-rule-row' });

			const colSelect = topRow.createEl('select', { cls: 'dropdown csv-deck-filter-select is-col' });
			for (const col of this.columns) {
				const opt = colSelect.createEl('option', {
					text: col.name || `Column ${col.index + 1}`,
					value: col.key,
				});
				if (col.key === rule.columnKey) opt.selected = true;
			}
			colSelect.addEventListener('change', () => {
				rule.columnKey = colSelect.value;
			});

			const opSelect = topRow.createEl('select', { cls: 'dropdown csv-deck-filter-select is-op' });
			for (const op of FILTER_OPERATORS) {
				const opt = opSelect.createEl('option', {
					text: t(OPERATOR_LABELS[op]),
					value: op,
				});
				if (op === rule.operator) opt.selected = true;
			}

			const valInput = topRow.createEl('input', {
				cls: 'csv-deck-filter-val',
				attr: { type: 'text', placeholder: t('filterValuePlaceholder') },
			});
			valInput.value = rule.value;
			valInput.toggleClass('is-hidden', !operatorNeedsValue(rule.operator));

			opSelect.addEventListener('change', () => {
				const matched = FILTER_OPERATORS.find((op) => op === opSelect.value);
				if (!matched) return;
				rule.operator = matched;
				const needs = operatorNeedsValue(matched);
				valInput.toggleClass('is-hidden', !needs);
				if (needs) valInput.focus();
			});

			valInput.addEventListener('input', () => {
				rule.value = valInput.value;
			});

			const removeBtn = topRow.createEl('button', {
				cls: 'clickable-icon csv-deck-filter-remove',
				attr: { type: 'button', 'aria-label': t('clear') },
			});
			setIcon(removeBtn, ICONS.close);
			removeBtn.addEventListener('click', () => {
				this.drafts = this.drafts.filter((item) => item.id !== rule.id);
				this.renderList();
			});

			const bottomRow = card.createDiv({ cls: 'csv-deck-rule-bottom' });

			const scopeGroup = bottomRow.createDiv({ cls: 'csv-deck-rule-scope' });
			for (const scope of ['cell', 'row'] as const) {
				const btn = scopeGroup.createEl('button', {
					cls: rule.scope === scope ? 'csv-deck-rule-scope-btn is-active' : 'csv-deck-rule-scope-btn',
					text: scope === 'cell' ? t('ruleScopeCell') : t('ruleScopeRow'),
					attr: { type: 'button' },
				});
				btn.addEventListener('click', () => {
					rule.scope = scope;
					for (const sibling of Array.from(scopeGroup.querySelectorAll('.csv-deck-rule-scope-btn'))) {
						sibling.toggleClass('is-active', sibling === btn);
					}
				});
			}

			const swatches = bottomRow.createDiv({ cls: 'csv-deck-rule-swatches' });
			for (let tone = 0; tone < PILL_TONES; tone++) {
				const labelKey = TONE_LABELS[tone] ?? 'toneAccent';
				const swatch = swatches.createEl('button', {
					cls:
						rule.tone === tone
							? `csv-deck-rule-swatch is-tone-${tone} is-active`
							: `csv-deck-rule-swatch is-tone-${tone}`,
					attr: { type: 'button', 'aria-label': t(labelKey) },
				});
				swatch.addEventListener('click', () => {
					rule.tone = tone;
					for (const sibling of Array.from(swatches.querySelectorAll('.csv-deck-rule-swatch'))) {
						sibling.toggleClass('is-active', sibling === swatch);
					}
				});
			}
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

import type { App, FuzzyMatch, TFile } from 'obsidian';
import { FuzzySuggestModal, Modal, Scope, Setting, renderMatches, setIcon } from 'obsidian';

import { prioritizeCsvNames } from './csvFileSearch.ts';
import { formatCsvFileCount, t } from './i18n.ts';
import { ICONS } from './icons.ts';
import { FUNCTIONS, formulaError } from './table/formula.ts';

/** The Ribbon picker keeps Obsidian's keyboard, pointer and mobile sheet behaviour. */
export class CsvFileSuggestModal extends FuzzySuggestModal<TFile> {
	private static nextId = 0;
	private readonly files: readonly TFile[];
	private readonly currentPath?: string;
	private readonly onChoose: (file: TFile) => void;
	private readonly countEl: HTMLElement;
	private readonly clearEl: HTMLElement | null;
	private readonly selectionObserver: MutationObserver;
	private optionId = 0;

	constructor(app: App, files: readonly TFile[], onChoose: (file: TFile) => void, currentPath?: string) {
		super(app);
		this.files = files;
		this.currentPath = currentPath;
		this.onChoose = onChoose;
		this.modalEl.addClass('csv-deck-file-picker');
		this.setPlaceholder(t('browseCsvPlaceholder'));
		this.emptyStateText = t('csvNoResults');
		const search = this.inputEl.parentElement?.createSpan({
			cls: 'csv-deck-file-search-icon',
			attr: { 'aria-hidden': 'true' },
		});
		if (search) setIcon(search, ICONS.search);
		this.clearEl = this.modalEl.querySelector('.search-input-clear-button');
		this.clearEl?.setAttrs({ role: 'button', tabindex: 0 });
		// Refocus before the native clear action hides the button on phones.
		this.clearEl?.addEventListener(
			'click',
			() => {
				if (this.inputEl.value) this.inputEl.focus();
			},
			{ capture: true },
		);
		this.clearEl?.addEventListener('keydown', (event) => {
			if (event.key !== ' ') return;
			event.preventDefault();
			this.clearEl?.click();
		});

		this.setInstructions([
			{ command: '↑ ↓', purpose: t('csvSelectFile') },
			{ command: '↵', purpose: t('csvOpenFile') },
			{ command: 'Esc', purpose: t('close') },
		]);
		const bar = this.modalEl.querySelector<HTMLElement>('.prompt-instructions') ?? this.modalEl.createDiv();
		bar.addClass('csv-deck-file-bar');
		this.countEl = bar.createSpan({ cls: 'csv-deck-file-count', attr: { role: 'status' } });
		bar.prepend(this.countEl);
		const cancel = bar.createEl('button', { cls: 'csv-deck-file-cancel', text: t('cancel') });
		cancel.addEventListener('click', () => this.close());

		// The native picker captures Enter before a focused button receives it.
		this.scope = new Scope(this.scope);
		this.scope.register([], 'Enter', (event) => {
			if (event.isComposing) return true;
			if (event.target === cancel) this.close();
			else if (this.clearEl && event.target === this.clearEl) this.clearEl.click();
			else this.selectActiveSuggestion(event);
			return false;
		});

		this.selectionObserver = this.trackSelection();
	}

	/** Mirror the host's selection for assistive technology without handling arrow keys ourselves. */
	private trackSelection(): MutationObserver {
		const listId = `csv-deck-file-list-${++CsvFileSuggestModal.nextId}`;
		this.countEl.id = `${listId}-count`;
		this.resultContainerEl.setAttrs({ id: listId, role: 'listbox', 'aria-labelledby': this.countEl.id });
		this.inputEl.setAttrs({
			role: 'combobox',
			'aria-label': t('browseCsvPlaceholder'),
			'aria-expanded': true,
			'aria-autocomplete': 'list',
			'aria-controls': listId,
		});
		const observer = new MutationObserver(() => {
			const active = this.resultContainerEl.querySelector('.csv-deck-file-option.is-selected');
			this.resultContainerEl.querySelector('[aria-selected="true"]')?.setAttr('aria-selected', false);
			active?.setAttr('aria-selected', true);
			this.inputEl.setAttr('aria-activedescendant', active?.id ?? null);
		});
		observer.observe(this.resultContainerEl, { childList: true, subtree: true, attributeFilter: ['class'] });
		return observer;
	}

	override onClose(): void {
		this.selectionObserver.disconnect();
		super.onClose();
	}

	override getItems(): TFile[] {
		return [...this.files];
	}

	override getItemText(file: TFile): string {
		return file.path;
	}

	override getSuggestions(query: string): FuzzyMatch<TFile>[] {
		const results = super.getSuggestions(query);
		this.countEl.setText(formatCsvFileCount(results.length, this.limit));
		this.clearEl?.setAttribute('aria-label', t(query ? 'clearSearch' : 'close'));
		return prioritizeCsvNames(results, query, this.currentPath);
	}

	override renderSuggestion({ item, match }: FuzzyMatch<TFile>, el: HTMLElement): void {
		el.addClass('csv-deck-file-option');
		el.setAttrs({ id: `${this.resultContainerEl.id}-${++this.optionId}`, role: 'option' });
		const icon = el.createSpan({ cls: 'csv-deck-file-icon', attr: { 'aria-hidden': 'true' } });
		setIcon(icon, ICONS.csvFile);
		const info = el.createDiv({ cls: 'csv-deck-file-info' });
		const name = info.createDiv({ cls: 'csv-deck-file-name', attr: { dir: 'auto' } });
		const path = info.createDiv({ cls: 'csv-deck-file-path', attr: { dir: 'auto' } });
		// Obsidian's match offsets refer to the whole vault path, including the slash.
		const offset = item.path.length - item.name.length;
		renderMatches(name, item.basename, match.matches, -offset);
		const extension = name.createSpan({ cls: 'csv-deck-file-extension' });
		renderMatches(extension, item.name.slice(item.basename.length), match.matches, -offset - item.basename.length);
		if (offset) renderMatches(path, item.path.slice(0, offset - 1), match.matches);
		else path.setText(t('csvVaultRoot'));
		if (item.path === this.currentPath) {
			el.setAttr('aria-current', 'true');
			el.createSpan({ cls: 'csv-deck-file-current', text: t('currentFile') });
		}
	}

	override onChooseItem(file: TFile): void {
		this.onChoose(file);
	}
}

/**
 * The dialogs a table needs: "are you sure" before something irreversible,
 * "what should it be called" for a header, and the formula editor.
 *
 * All of them resolve rather than call back, because every caller is already in
 * an async handler and a promise keeps the operation in one place instead of
 * splitting it across a continuation.
 */

interface ConfirmOptions {
	title: string;
	message: string;
	/** The label on the button that does the thing. */
	cta: string;
	destructive?: boolean;
}

export function confirm(app: App, options: ConfirmOptions): Promise<boolean> {
	return new Promise((resolve) => {
		new ConfirmModal(app, options, resolve).open();
	});
}

class ConfirmModal extends Modal {
	private readonly options: ConfirmOptions;
	private readonly resolve: (value: boolean) => void;
	private answered = false;

	constructor(app: App, options: ConfirmOptions, resolve: (value: boolean) => void) {
		super(app);
		this.options = options;
		this.resolve = resolve;
	}

	override onOpen(): void {
		this.titleEl.setText(this.options.title);
		this.contentEl.createEl('p', { text: this.options.message });

		new Setting(this.contentEl)
			.addButton((button) =>
				button.setButtonText(t('cancel')).onClick(() => {
					this.close();
				}),
			)
			.addButton((button) => {
				button.setButtonText(this.options.cta).onClick(() => {
					this.answered = true;
					this.close();
				});
				// setWarning rather than setDestructive: the latter arrived in 1.13
				// and this plugin runs on 1.8.
				if (this.options.destructive) button.setWarning();
				else button.setCta();
				// Enter confirms, which is what a keyboard-driven table wants.
				button.buttonEl.focus();
			});
	}

	override onClose(): void {
		this.contentEl.empty();
		// Closing by Escape or by clicking away is a "no", and there is exactly
		// one place that decides that.
		this.resolve(this.answered);
	}
}

interface PromptOptions {
	title: string;
	label: string;
	value?: string;
	cta?: string;
}

/** Resolves with the text, or null when the dialog was dismissed. */
export function prompt(app: App, options: PromptOptions): Promise<string | null> {
	return new Promise((resolve) => {
		new PromptModal(app, options, resolve).open();
	});
}

class PromptModal extends Modal {
	private readonly options: PromptOptions;
	private readonly resolve: (value: string | null) => void;
	private value: string;
	private submitted = false;

	constructor(app: App, options: PromptOptions, resolve: (value: string | null) => void) {
		super(app);
		this.options = options;
		this.resolve = resolve;
		this.value = options.value ?? '';
	}

	override onOpen(): void {
		this.titleEl.setText(this.options.title);

		const setting = new Setting(this.contentEl).setName(this.options.label).addText((text) => {
			text.setValue(this.value).onChange((value) => {
				this.value = value;
			});
			text.inputEl.focus();
			text.inputEl.select();
			text.inputEl.addEventListener('keydown', (event) => {
				if (event.key !== 'Enter' || event.isComposing) return;
				event.preventDefault();
				this.submit();
			});
		});
		setting.controlEl.addClass('csv-deck-prompt-control');

		new Setting(this.contentEl).addButton((button) =>
			button
				.setButtonText(this.options.cta ?? t('save'))
				.setCta()
				.onClick(() => {
					this.submit();
				}),
		);
	}

	private submit(): void {
		this.submitted = true;
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
		this.resolve(this.submitted ? this.value : null);
	}
}

export interface FormulaDraft {
	name: string;
	formula: string;
}

interface FormulaOptions extends FormulaDraft {
	title: string;
	cta: string;
	/** The column names the formula can refer to, listed so they need not be remembered. */
	columns: string[];
}

/** Resolves with the name and formula, or null when the dialog was dismissed. */
export function formulaPrompt(app: App, options: FormulaOptions): Promise<FormulaDraft | null> {
	return new Promise((resolve) => {
		new FormulaModal(app, options, resolve).open();
	});
}

/**
 * The formula editor.
 *
 * It checks as you type and refuses to close on something that does not parse,
 * which is the one place this plugin is willing to be obstructive: a column
 * saved with a broken formula is a column of `#error` in every row, and the
 * dialog already knows what is wrong with it.
 *
 * What it cannot check is whether the column names exist — the dialog has the
 * names but a formula may be typed against a file that is about to change — so
 * those are listed instead, and a name that turns out to be wrong shows up as an
 * error in the cells rather than here.
 */
class FormulaModal extends Modal {
	private readonly options: FormulaOptions;
	private readonly resolve: (value: FormulaDraft | null) => void;
	private draft: FormulaDraft;
	private submitted = false;
	private errorEl: HTMLElement | null = null;

	constructor(app: App, options: FormulaOptions, resolve: (value: FormulaDraft | null) => void) {
		super(app);
		this.options = options;
		this.resolve = resolve;
		this.draft = { name: options.name, formula: options.formula };
	}

	override onOpen(): void {
		this.titleEl.setText(this.options.title);
		this.contentEl.addClass('csv-deck-formula-modal');

		new Setting(this.contentEl).setName(t('formulaColumnName')).addText((text) => {
			text.setValue(this.draft.name).onChange((value) => {
				this.draft.name = value;
			});
			text.inputEl.focus();
			text.inputEl.select();
		});

		const formula = new Setting(this.contentEl)
			.setName(t('formulaLabel'))
			.setDesc(t('formulaDesc'))
			.addTextArea((area) => {
				area.setValue(this.draft.formula).onChange((value) => {
					this.draft.formula = value;
					this.showError();
				});
				area.inputEl.rows = 3;
				area.inputEl.spellcheck = false;
				area.inputEl.addClass('csv-deck-formula-input');
				area.inputEl.addEventListener('keydown', (event) => {
					// Enter submits, as everywhere else here; a formula long enough to
					// want a line break in it can still have one with Shift.
					if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
					event.preventDefault();
					this.submit();
				});
			});
		formula.controlEl.addClass('csv-deck-formula-control');

		this.errorEl = this.contentEl.createDiv({ cls: 'csv-deck-formula-error' });
		this.showError();

		this.reference();

		new Setting(this.contentEl)
			.addButton((button) =>
				button.setButtonText(t('cancel')).onClick(() => {
					this.close();
				}),
			)
			.addButton((button) =>
				button
					.setButtonText(this.options.cta)
					.setCta()
					.onClick(() => this.submit()),
			);
	}

	/** The two things nobody remembers: what the columns are called, and what the functions are. */
	private reference(): void {
		const details = this.contentEl.createEl('details', { cls: 'csv-deck-formula-help' });
		details.createEl('summary', { text: t('formulaHelpTitle') });

		const columns = details.createDiv({ cls: 'csv-deck-formula-columns' });
		columns.createEl('p', {
			cls: 'setting-item-description',
			text: this.options.columns.length > 0 ? t('formulaClickToInsert') : t('formulaNoNamedCols'),
		});
		for (const name of this.options.columns) {
			const chip = columns.createEl('button', { cls: 'csv-deck-formula-chip', text: `[${name}]` });
			chip.addEventListener('click', (event) => {
				event.preventDefault();
				this.insert(`[${name}]`);
			});
		}

		const list = details.createEl('ul', { cls: 'csv-deck-formula-functions' });
		for (const spec of Object.values(FUNCTIONS)) {
			const item = list.createEl('li');
			item.createEl('code', { text: spec.signature });
			item.createSpan({ text: ` ${spec.summary}` });
		}
	}

	private insert(text: string): void {
		const input = this.contentEl.querySelector<HTMLTextAreaElement>('.csv-deck-formula-input');
		if (!input) return;
		const at = input.selectionStart ?? input.value.length;
		input.value = `${input.value.slice(0, at)}${text}${input.value.slice(input.selectionEnd ?? at)}`;
		this.draft.formula = input.value;
		input.focus();
		input.setSelectionRange(at + text.length, at + text.length);
		this.showError();
	}

	private showError(): void {
		const error = this.errorEl;
		if (!error) return;
		const message = this.draft.formula.trim() === '' ? null : formulaError(this.draft.formula);
		error.setText(message ?? '');
		error.toggleClass('is-visible', message !== null);
	}

	private submit(): void {
		if (formulaError(this.draft.formula) !== null) {
			this.showError();
			return;
		}
		this.submitted = true;
		this.close();
	}

	override onClose(): void {
		this.contentEl.empty();
		this.resolve(this.submitted ? this.draft : null);
	}
}

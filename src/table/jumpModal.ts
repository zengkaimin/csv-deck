import type { App, FuzzyMatch } from 'obsidian';
import { FuzzySuggestModal } from 'obsidian';

import { columnTypeLabel, formatRowNumber, t } from '../i18n.ts';
import type { Column, TableModel } from './viewModel.ts';

/**
 * Native Obsidian `FuzzySuggestModal` pickers for instant row and column
 * jumping inside large CSV files — identical in feel to Obsidian's Quick Switcher.
 */

export interface JumpRowItem {
	rowIndex: number;
	title: string;
	preview: string;
	searchText: string;
}

export function openJumpToRowModal(
	app: App,
	model: TableModel,
	rowOrder: readonly number[],
	onChoose: (rowIndex: number) => void,
): void {
	const items = buildJumpRowItems(model, rowOrder);
	new JumpToRowModal(app, items, onChoose).open();
}

export function openJumpToColumnModal(
	app: App,
	columns: readonly Column[],
	hiddenKeys: ReadonlySet<string>,
	onChoose: (column: Column) => void,
): void {
	new JumpToColumnModal(app, columns, hiddenKeys, onChoose).open();
}

function buildJumpRowItems(model: TableModel, rowOrder: readonly number[]): JumpRowItem[] {
	const cols = model.columns;
	const primary = cols[0];
	const previewCols = cols.slice(1, 5);
	const items: JumpRowItem[] = [];

	for (const rowIndex of rowOrder) {
		const primaryVal = primary ? model.values.text(rowIndex, primary).trim().split('\n')[0] ?? '' : '';
		const title = primaryVal || formatRowNumber(rowIndex);

		const snippets: string[] = [];
		for (const col of previewCols) {
			const val = model.values.text(rowIndex, col).trim().split('\n')[0] ?? '';
			if (val) snippets.push(val);
			if (snippets.length >= 3) break;
		}
		const preview = snippets.join(' · ');

		const allParts: string[] = [`#${rowIndex}`, title];
		for (const col of cols.slice(1, 10)) {
			const val = model.values.text(rowIndex, col).trim();
			if (val) allParts.push(val);
		}
		items.push({
			rowIndex,
			title,
			preview,
			searchText: allParts.join(' '),
		});
	}

	return items;
}

class JumpToRowModal extends FuzzySuggestModal<JumpRowItem> {
	private readonly items: readonly JumpRowItem[];
	private readonly onPick: (rowIndex: number) => void;

	constructor(app: App, items: readonly JumpRowItem[], onPick: (rowIndex: number) => void) {
		super(app);
		this.items = items;
		this.onPick = onPick;
		this.setPlaceholder(t('jumpRowPlaceholder'));
	}

	override getItems(): JumpRowItem[] {
		return [...this.items];
	}

	override getItemText(item: JumpRowItem): string {
		return item.searchText;
	}

	override renderSuggestion(match: FuzzyMatch<JumpRowItem>, el: HTMLElement): void {
		const item = match.item;
		el.addClass('csv-deck-jump-item');
		const top = el.createDiv({ cls: 'csv-deck-jump-top' });
		top.createSpan({ cls: 'csv-deck-jump-badge', text: `#${item.rowIndex}` });
		top.createSpan({ cls: 'csv-deck-jump-title', text: item.title });
		if (item.preview) {
			el.createDiv({ cls: 'csv-deck-jump-sub', text: item.preview });
		}
	}

	override onChooseItem(item: JumpRowItem): void {
		this.onPick(item.rowIndex);
	}
}

class JumpToColumnModal extends FuzzySuggestModal<Column> {
	private readonly columns: readonly Column[];
	private readonly hiddenKeys: ReadonlySet<string>;
	private readonly onPick: (column: Column) => void;

	constructor(
		app: App,
		columns: readonly Column[],
		hiddenKeys: ReadonlySet<string>,
		onPick: (column: Column) => void,
	) {
		super(app);
		this.columns = columns;
		this.hiddenKeys = hiddenKeys;
		this.onPick = onPick;
		this.setPlaceholder(t('jumpColPlaceholder'));
	}

	override getItems(): Column[] {
		return [...this.columns];
	}

	override getItemText(column: Column): string {
		const name = column.name || `Column ${column.index + 1}`;
		return `${name} ${columnTypeLabel(column.type)}`;
	}

	override renderSuggestion(match: FuzzyMatch<Column>, el: HTMLElement): void {
		const column = match.item;
		el.addClass('csv-deck-jump-item');
		const top = el.createDiv({ cls: 'csv-deck-jump-top' });
		top.createSpan({ cls: 'csv-deck-jump-badge', text: `#${column.index + 1}` });
		const nameEl = top.createSpan({
			cls: 'csv-deck-jump-title',
			text: column.name || `Column ${column.index + 1}`,
		});
		if (!column.name) nameEl.addClass('is-unnamed');
		top.createSpan({ cls: 'csv-deck-card-badge', text: columnTypeLabel(column.type) });
		if (this.hiddenKeys.has(column.key)) {
			top.createSpan({ cls: 'csv-deck-card-badge is-hidden-col', text: t('hiddenInTable') });
		}
	}

	override onChooseItem(column: Column): void {
		this.onPick(column);
	}
}

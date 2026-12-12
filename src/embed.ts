import type { Extension } from '@codemirror/state';
import type { EditorView, PluginValue } from '@codemirror/view';
import { ViewPlugin } from '@codemirror/view';
import type { App, MarkdownPostProcessorContext } from 'obsidian';
import { Keymap, MarkdownRenderChild, TFile, debounce, editorInfoField, setIcon, setTooltip } from 'obsidian';

import { copyText } from './clipboard.ts';
import type { CsvDocument } from './csv/document.ts';
import { parseCsv } from './csv/parse.ts';
import { columnLabel, formatColCount, formatEmbedMoreRows, formatRowCount, t } from './i18n.ts';
import { ICONS } from './icons.ts';
import { toMarkdownTable } from './markdownTable.ts';
import { isUrl } from './table/fields.ts';
import {
	compileConditionalRules,
	matchCellRuleTone,
	matchRowRuleTone,
	resolveOptionTone,
} from './table/richFields.ts';
import { renderRichValue } from './table/richRender.ts';
import { shortenUrl, visibleColumnsOf } from './table/viewHelpers.ts';
import type { SortState, ViewState } from './table/viewModel.ts';
import { CELL_ERROR, buildModel, emptyViewState, isFiltering, nextSort, sortRank } from './table/viewModel.ts';

/**
 * Renders `![[table.csv]]` embeds inside Markdown notes as a rich, live-updating
 * Linear-styled table card.
 *
 * Automatically inherits the CSV's saved view state from `data.json` (filters,
 * sorting, hidden columns, derived columns, pills, pinned option colours, rich
 * field formats, and conditional highlighting), supports temporary click-to-sort
 * on embedded column headers, and offers 1-click Copy Markdown & Open in CSV Deck.
 */

const MAX_EMBED_ROWS = 15;
const MAX_EMBED_COLS = 12;
const EMBED_REFRESH_MS = 250;
const EMBED_HOST_CLASS = 'csv-deck-embed-host';
/** How many frames a Live Preview embed is given to finish loading before it is left alone. */
const EMBED_LOAD_RETRIES = 60;

export type ViewStateChangeSubscriber = (
	listener: (changedPaths: ReadonlySet<string> | null) => void,
) => () => void;

export function registerCsvEmbedPostProcessor(
	app: App,
	register: (processor: (el: HTMLElement, ctx: MarkdownPostProcessorContext) => void) => void,
	getViewStateFor?: (path: string) => ViewState,
	onViewStateChange?: ViewStateChangeSubscriber,
): void {
	register((el, ctx) => {
		const embeds = Array.from(el.querySelectorAll<HTMLElement>('.internal-embed'));
		for (const embed of embeds) {
			const file = csvEmbedTarget(app, embed, ctx.sourcePath);
			if (!file) continue;
			embed.addClass(EMBED_HOST_CLASS);
			const child = new CsvEmbedChild(app, embed, file, getViewStateFor, onViewStateChange);
			ctx.addChild(child);
		}
	});
}

/** The CSV an embed points at, or null when it is not ours to draw, or already drawn. */
function csvEmbedTarget(app: App, embed: HTMLElement, sourcePath: string): TFile | null {
	if (embed.hasClass(EMBED_HOST_CLASS)) return null;
	const src = embed.getAttribute('src')?.trim() ?? '';
	if (!src || !/\.csv(?:$|[#|])/i.test(src)) return null;
	const cleanLink = src.split(/[#|]/)[0]?.trim() ?? '';
	if (!cleanLink) return null;

	const file = app.metadataCache.getFirstLinkpathDest(cleanLink, sourcePath);
	return file instanceof TFile && file.extension.toLowerCase() === 'csv' ? file : null;
}

/**
 * The same card in Live Preview.
 *
 * A Markdown post-processor only sees what the reading view renders. In Live
 * Preview an embed is a widget the editor builds itself, and for a file type
 * Obsidian has no viewer for, that widget is a bare link to the file. So the
 * editor is watched instead: after each update, any CSV embed it has put on
 * screen is given the card, and the card is let go when the editor takes the
 * widget away, which it does whenever the cursor enters that line.
 */
export function csvEmbedEditorExtension(
	app: App,
	getViewStateFor?: (path: string) => ViewState,
	onViewStateChange?: ViewStateChangeSubscriber,
): Extension {
	return ViewPlugin.fromClass(
		class implements PluginValue {
			private readonly view: EditorView;
			private readonly children = new Map<HTMLElement, CsvEmbedChild>();
			private frame: number | null = null;
			/** Scans left for embeds Obsidian has created and not yet finished filling in. */
			private retries = 0;

			constructor(view: EditorView) {
				this.view = view;
				this.schedule();
			}

			update(): void {
				this.retries = EMBED_LOAD_RETRIES;
				this.schedule();
			}

			destroy(): void {
				if (this.frame !== null) this.view.dom.win.cancelAnimationFrame(this.frame);
				this.frame = null;
				for (const child of this.children.values()) child.unload();
				this.children.clear();
			}

			// The editor updates its plugins before its DOM, so the widgets this
			// update brings in are only there to be found a frame later.
			private schedule(): void {
				if (this.frame !== null) return;
				this.frame = this.view.dom.win.requestAnimationFrame(() => {
					this.frame = null;
					this.scan();
				});
			}

			private scan(): void {
				for (const [embed, child] of this.children) {
					if (embed.isConnected) continue;
					child.unload();
					this.children.delete(embed);
				}

				const sourcePath = this.view.state.field(editorInfoField, false)?.file?.path ?? '';
				let waiting = false;
				for (const embed of Array.from(this.view.contentDOM.querySelectorAll<HTMLElement>('.internal-embed'))) {
					if (this.children.has(embed)) continue;
					const file = csvEmbedTarget(app, embed, sourcePath);
					if (!file) continue;
					// Obsidian fills the widget in after creating it. Drawing first
					// would leave its file link sitting inside the card.
					if (!embed.hasClass('is-loaded')) {
						waiting = true;
						continue;
					}
					embed.addClass(EMBED_HOST_CLASS);
					const child = new CsvEmbedChild(app, embed, file, getViewStateFor, onViewStateChange);
					this.children.set(embed, child);
					child.load();
				}
				if (waiting && this.retries > 0) {
					this.retries--;
					this.schedule();
				}
			}
		},
	);
}

class CsvEmbedChild extends MarkdownRenderChild {
	private readonly app: App;
	private readonly file: TFile;
	private readonly getViewStateFor?: (path: string) => ViewState;
	private readonly onViewStateChange?: ViewStateChangeSubscriber;
	/** Optional temporary sort override when the reader clicks an embedded column header. */
	private localSort: SortState[] | null = null;
	/** The file as last read, so a change of view state alone does not parse it again. */
	private parsed: { text: string; doc: CsvDocument } | null = null;
	/** Counts renders, so one that was overtaken while reading the file draws nothing. */
	private renderRun = 0;
	/**
	 * A CSV being edited is written on every keystroke's worth of changes, and
	 * each write would otherwise parse the whole file again for a card that
	 * shows fifteen rows of it.
	 */
	private readonly refresh = debounce(() => void this.render(), EMBED_REFRESH_MS, true);

	constructor(
		app: App,
		containerEl: HTMLElement,
		file: TFile,
		getViewStateFor?: (path: string) => ViewState,
		onViewStateChange?: ViewStateChangeSubscriber,
	) {
		super(containerEl);
		this.app = app;
		this.file = file;
		this.getViewStateFor = getViewStateFor;
		this.onViewStateChange = onViewStateChange;
	}

	override onload(): void {
		void this.render();
		this.register(() => this.refresh.cancel());
		this.registerEvent(
			this.app.vault.on('modify', (modified) => {
				if (modified.path === this.file.path) this.refresh();
			}),
		);
		if (this.onViewStateChange) {
			this.register(
				this.onViewStateChange((changedPaths) => {
					if (changedPaths === null || changedPaths.has(this.file.path)) {
						this.refresh();
					}
				}),
			);
		}
	}

	private async render(): Promise<void> {
		const run = ++this.renderRun;
		let text: string;
		try {
			text = await this.app.vault.cachedRead(this.file);
		} catch {
			return;
		}
		if (run !== this.renderRun || !this.containerEl.isConnected) return;

		if (this.parsed?.text !== text) this.parsed = { text, doc: parseCsv(text) };
		const doc = this.parsed.doc;
		const baseState = this.getViewStateFor ? this.getViewStateFor(this.file.path) : emptyViewState();
		const activeSort = this.localSort ?? baseState.sort;
		const effectiveState: ViewState = {
			...baseState,
			sort: activeSort,
			search: '',
		};

		const model = buildModel(doc, effectiveState);
		const visibleCols = visibleColumnsOf(model.columns, effectiveState.hidden);
		const columns = visibleCols.length > 0 ? visibleCols : model.columns;
		const totalCols = columns.length;
		const filtered = isFiltering(effectiveState);

		this.containerEl.empty();
		const card = this.containerEl.createDiv({ cls: 'csv-deck-embed' });

		const head = card.createDiv({ cls: 'csv-deck-embed-head' });
		const titleWrap = head.createDiv({ cls: 'csv-deck-embed-title-wrap' });
		const iconEl = titleWrap.createSpan({ cls: 'csv-deck-embed-icon' });
		setIcon(iconEl, ICONS.table);
		titleWrap.createSpan({ cls: 'csv-deck-embed-title', text: this.file.basename });
		const rowMeta = filtered
			? `${model.visible.length}/${model.total}`
			: formatRowCount(model.total);
		titleWrap.createSpan({
			cls: 'csv-deck-embed-meta',
			text: `${rowMeta} · ${formatColCount(totalCols)}`,
		});

		const actions = head.createDiv({ cls: 'csv-deck-embed-actions' });

		if (totalCols > 0 && model.visible.length > 0) {
			const copyBtn = actions.createEl('button', {
				cls: 'clickable-icon csv-deck-embed-copy',
				attr: { type: 'button', 'aria-label': t('copyAsMarkdown') },
			});
			setIcon(copyBtn, ICONS.markdown);
			setTooltip(copyBtn, filtered ? t('copyFilteredMarkdown') : t('copyAsMarkdown'));
			copyBtn.addEventListener('click', (event: MouseEvent) => {
				event.preventDefault();
				event.stopPropagation();
				const matrix: string[][] = [columns.map((c) => c.name)];
				for (const rowIndex of model.visible) {
					matrix.push(columns.map((c) => model.values.text(rowIndex, c)));
				}
				void copyText(toMarkdownTable(matrix), t('copiedMarkdownNotice'));
			});
		}

		const openBtn = actions.createEl('button', {
			cls: 'csv-deck-embed-open',
			attr: { type: 'button' },
		});
		const openIcon = openBtn.createSpan({ cls: 'csv-deck-embed-open-icon' });
		setIcon(openIcon, ICONS.external);
		openBtn.createSpan({ cls: 'csv-deck-embed-open-label', text: t('openInCsvDeck') });
		setTooltip(openBtn, this.file.path);
		openBtn.addEventListener('click', (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			const leaf = this.app.workspace.getLeaf(Keymap.isModEvent(event));
			void leaf.openFile(this.file);
		});

		if (totalCols === 0 || doc.rows.length === 0) {
			card.createDiv({ cls: 'csv-deck-embed-empty', text: t('fileEmpty') });
			return;
		}

		const shownCols = columns.slice(0, MAX_EMBED_COLS);
		const shownRows = model.visible.slice(0, MAX_EMBED_ROWS);
		const hasMoreCols = totalCols > shownCols.length;
		const pillSet = new Set(effectiveState.pills);
		const compiledRules = compileConditionalRules(effectiveState.conditionalRules, model.columns);

		const scroll = card.createDiv({ cls: 'csv-deck-embed-scroll' });
		const table = scroll.createEl('table', { cls: 'csv-deck-embed-table' });
		const thead = table.createEl('thead');
		const headerRow = thead.createEl('tr');

		for (const col of shownCols) {
			const th = headerRow.createEl('th', { cls: 'is-sortable' });
			const label = th.createSpan({ text: columnLabel(col) });
			const rank = sortRank(activeSort, col.index);
			if (rank) {
				th.addClass('is-sorted');
				const arrow = th.createSpan({ cls: 'csv-deck-embed-sort' });
				setIcon(arrow, rank.descending ? ICONS.arrowDown : ICONS.arrowUp);
			}
			label.setAttr('title', t('sortByColumn'));
			th.addEventListener('click', (event: MouseEvent) => {
				event.preventDefault();
				event.stopPropagation();
				this.localSort = nextSort(activeSort, col.index, event.shiftKey);
				void this.render();
			});
		}
		if (hasMoreCols) {
			headerRow.createEl('th', { cls: 'is-more-col', text: `+${totalCols - shownCols.length}` });
		}

		const tbody = table.createEl('tbody');
		if (shownRows.length === 0) {
			const tr = tbody.createEl('tr');
			const td = tr.createEl('td', {
				cls: 'csv-deck-embed-empty-cell',
				text: filtered ? t('noRowsMatch') : t('headerOnly'),
			});
			td.colSpan = shownCols.length + (hasMoreCols ? 1 : 0);
		} else {
			for (const rowIndex of shownRows) {
				const tr = tbody.createEl('tr');
				const rowTone = matchRowRuleTone(compiledRules, rowIndex, model);
				if (rowTone !== null) tr.addClass('is-rule-row', `is-rule-tone-${rowTone}`);

				for (const col of shownCols) {
					const val = model.values.text(rowIndex, col);
					const td = tr.createEl('td');
					const cellTone = matchCellRuleTone(compiledRules, col.key, val);
					if (cellTone !== null) td.addClass('is-rule-cell', `is-rule-tone-${cellTone}`);

					const isError = col.computed !== undefined && val === CELL_ERROR;
					const format = effectiveState.fieldFormats[col.key];
					const colColors = effectiveState.optionColors[col.key];

					if (!isError && format && renderRichValue(td, val, format, { colColors })) {
						// Rendered by shared rich-field renderer.
					} else if (!isError && pillSet.has(col.key) && val.trim() !== '') {
						const tone = resolveOptionTone(val, colColors);
						td.createSpan({ cls: `csv-deck-pill is-tone-${tone}`, text: val.trim() });
					} else if (!isError && isUrl(val)) {
						td.addClass('is-url');
						td.setText(shortenUrl(val.trim()));
					} else {
						td.setText(val.trim());
					}
				}
				if (hasMoreCols) {
					tr.createEl('td', { cls: 'is-more-col', text: '…' });
				}
			}
		}

		if (model.visible.length > shownRows.length) {
			const foot = card.createDiv({ cls: 'csv-deck-embed-foot' });
			foot.setText(formatEmbedMoreRows(model.visible.length - shownRows.length));
		}
	}
}

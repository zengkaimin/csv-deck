import type { App, MarkdownPostProcessorContext } from 'obsidian';
import { Keymap, MarkdownRenderChild, TFile, setIcon, setTooltip } from 'obsidian';

import { parseCsv } from './csv/parse.ts';
import { cellValue, columnCount } from './csv/document.ts';
import { formatColCount, formatEmbedMoreRows, formatRowCount, t } from './i18n.ts';
import { ICONS } from './icons.ts';
import { isUrl } from './table/fields.ts';
import { shortenUrl } from './table/viewHelpers.ts';

/**
 * Renders `![[table.csv]]` embeds inside Markdown notes as a clean, read-only
 * Linear-styled table card with live refresh when the CSV changes and a 1-click
 * "Open in CSV Deck" button.
 */

const MAX_EMBED_ROWS = 12;
const MAX_EMBED_COLS = 12;

export function registerCsvEmbedPostProcessor(
	app: App,
	register: (processor: (el: HTMLElement, ctx: MarkdownPostProcessorContext) => void) => void,
): void {
	register((el, ctx) => {
		const embeds = Array.from(el.querySelectorAll<HTMLElement>('.internal-embed'));
		for (const embed of embeds) {
			const src = embed.getAttribute('src')?.trim() ?? '';
			if (!src || !/\.csv(?:$|[#|])/i.test(src)) continue;
			const cleanLink = src.split(/[#|]/)[0]?.trim() ?? '';
			if (!cleanLink) continue;

			const file = app.metadataCache.getFirstLinkpathDest(cleanLink, ctx.sourcePath);
			if (!(file instanceof TFile) || file.extension.toLowerCase() !== 'csv') continue;

			embed.addClass('csv-deck-embed-host');
			const child = new CsvEmbedChild(app, embed, file);
			ctx.addChild(child);
		}
	});
}

class CsvEmbedChild extends MarkdownRenderChild {
	private readonly app: App;
	private readonly file: TFile;

	constructor(app: App, containerEl: HTMLElement, file: TFile) {
		super(containerEl);
		this.app = app;
		this.file = file;
	}

	override onload(): void {
		void this.render();
		this.registerEvent(
			this.app.vault.on('modify', (modified) => {
				if (modified.path === this.file.path) void this.render();
			}),
		);
	}

	private async render(): Promise<void> {
		let text: string;
		try {
			text = await this.app.vault.cachedRead(this.file);
		} catch {
			return;
		}
		if (!this.containerEl.isConnected) return;

		const doc = parseCsv(text);
		const totalCols = columnCount(doc);
		const bodyCount = Math.max(0, doc.rows.length - 1);

		this.containerEl.empty();
		const card = this.containerEl.createDiv({ cls: 'csv-deck-embed' });

		const head = card.createDiv({ cls: 'csv-deck-embed-head' });
		const titleWrap = head.createDiv({ cls: 'csv-deck-embed-title-wrap' });
		const iconEl = titleWrap.createSpan({ cls: 'csv-deck-embed-icon' });
		setIcon(iconEl, ICONS.table);
		titleWrap.createSpan({ cls: 'csv-deck-embed-title', text: this.file.basename });
		titleWrap.createSpan({
			cls: 'csv-deck-embed-meta',
			text: `${formatRowCount(bodyCount)} · ${formatColCount(totalCols)}`,
		});

		const openBtn = head.createEl('button', {
			cls: 'csv-deck-embed-open',
			attr: { type: 'button' },
		});
		const openIcon = openBtn.createSpan({ cls: 'csv-deck-embed-open-icon' });
		setIcon(openIcon, ICONS.external);
		openBtn.createSpan({ text: t('openInCsvDeck') });
		setTooltip(openBtn, this.file.path);
		this.registerDomEvent(openBtn, 'click', (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			const leaf = this.app.workspace.getLeaf(Keymap.isModEvent(event));
			void leaf.openFile(this.file);
		});

		if (totalCols === 0 || doc.rows.length === 0) {
			card.createDiv({ cls: 'csv-deck-embed-empty', text: t('fileEmpty') });
			return;
		}

		const shownCols = Math.min(totalCols, MAX_EMBED_COLS);
		const shownRows = Math.min(bodyCount, MAX_EMBED_ROWS);

		const scroll = card.createDiv({ cls: 'csv-deck-embed-scroll' });
		const table = scroll.createEl('table', { cls: 'csv-deck-embed-table' });
		const thead = table.createEl('thead');
		const headerRow = thead.createEl('tr');
		for (let c = 0; c < shownCols; c++) {
			const name = cellValue(doc, 0, c).trim() || `Column ${c + 1}`;
			headerRow.createEl('th', { text: name });
		}
		if (totalCols > shownCols) {
			headerRow.createEl('th', { cls: 'is-more-col', text: `+${totalCols - shownCols}` });
		}

		const tbody = table.createEl('tbody');
		if (shownRows === 0) {
			const tr = tbody.createEl('tr');
			const td = tr.createEl('td', {
				cls: 'csv-deck-embed-empty-cell',
				text: t('headerOnly'),
			});
			td.colSpan = shownCols + (totalCols > shownCols ? 1 : 0);
		} else {
			for (let r = 1; r <= shownRows; r++) {
				const tr = tbody.createEl('tr');
				for (let c = 0; c < shownCols; c++) {
					const val = cellValue(doc, r, c).trim();
					const td = tr.createEl('td');
					if (isUrl(val)) {
						td.addClass('is-url');
						td.setText(shortenUrl(val));
					} else {
						td.setText(val);
					}
				}
				if (totalCols > shownCols) {
					tr.createEl('td', { cls: 'is-more-col', text: '…' });
				}
			}
		}

		if (bodyCount > shownRows) {
			const foot = card.createDiv({ cls: 'csv-deck-embed-foot' });
			foot.setText(formatEmbedMoreRows(bodyCount - shownRows));
		}
	}
}

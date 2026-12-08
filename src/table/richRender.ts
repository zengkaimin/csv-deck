import {
	formatCurrencyValue,
	formatPercentValue,
	parseMultiSelect,
	parseProgress,
	parseRating,
	resolveOptionTone,
} from './richFields.ts';
import type { FieldFormat } from './richFields.ts';
import { splitHighlight } from './viewHelpers.ts';

/**
 * Shared DOM renderers for rich CSV field formats (multi-select tags, 1–5 star
 * rating, progress bar, currency, and percentage) across Table, Gallery, Board,
 * and Row Card Inspector.
 */

export function renderRichValue(
	parent: HTMLElement,
	value: string,
	format: FieldFormat,
	options: {
		colColors?: Readonly<Record<string, number>>;
		searchQuery?: string;
		interactive?: boolean;
		onRate?: (nextRating: string) => void;
	} = {},
): boolean {
	switch (format.kind) {
		case 'multiSelect': {
			const tags = parseMultiSelect(value);
			if (tags.length === 0) return false;
			const wrap = parent.createDiv({ cls: 'csv-deck-multi-pills' });
			for (const tag of tags) {
				const tone = resolveOptionTone(tag, options.colColors);
				const pill = wrap.createSpan({ cls: `csv-deck-pill is-tone-${tone}` });
				if (options.searchQuery) appendRichHighlight(pill, tag, options.searchQuery);
				else pill.setText(tag);
			}
			return true;
		}
		case 'rating': {
			const score = parseRating(value);
			const wrap = parent.createDiv({
				cls: options.interactive ? 'csv-deck-rating is-interactive' : 'csv-deck-rating',
			});
			for (let star = 1; star <= 5; star++) {
				const filled = star <= score;
				if (options.interactive && options.onRate) {
					const btn = wrap.createEl('button', {
						cls: filled ? 'csv-deck-star is-filled' : 'csv-deck-star',
						text: filled ? '★' : '☆',
						attr: { type: 'button', tabindex: '-1', 'aria-label': `${star}` },
					});
					btn.dataset['star'] = String(star);
					const pick = options.onRate;
					btn.addEventListener('mousedown', (event) => {
						event.preventDefault();
						event.stopPropagation();
					});
					btn.addEventListener('click', (event) => {
						event.stopPropagation();
						const next = star === score ? '' : String(star);
						pick(next);
					});
				} else {
					wrap.createSpan({
						cls: filled ? 'csv-deck-star is-filled' : 'csv-deck-star',
						text: filled ? '★' : '☆',
					});
				}
			}
			return true;
		}
		case 'progress': {
			const pct = parseProgress(value);
			if (pct === null) return false;
			const wrap = parent.createDiv({ cls: 'csv-deck-progress' });
			const track = wrap.createDiv({ cls: 'csv-deck-progress-track' });
			const fill = track.createDiv({ cls: 'csv-deck-progress-fill' });
			fill.setCssProps({ '--csv-deck-progress': `${pct}%` });
			if (pct >= 100) fill.addClass('is-complete');
			wrap.createSpan({ cls: 'csv-deck-progress-label', text: `${pct}%` });
			return true;
		}
		case 'currency': {
			const formatted = formatCurrencyValue(value, format.symbol ?? '$');
			if (formatted === null) return false;
			const span = parent.createSpan({ cls: 'csv-deck-formatted-num' });
			if (options.searchQuery) appendRichHighlight(span, formatted, options.searchQuery);
			else span.setText(formatted);
			return true;
		}
		case 'percent': {
			const formatted = formatPercentValue(value);
			if (formatted === null) return false;
			const span = parent.createSpan({ cls: 'csv-deck-formatted-num' });
			if (options.searchQuery) appendRichHighlight(span, formatted, options.searchQuery);
			else span.setText(formatted);
			return true;
		}
	}
}

function appendRichHighlight(parent: HTMLElement, text: string, query: string): void {
	const parts = splitHighlight(text, query);
	if (parts.length === 0) return;
	for (const part of parts) {
		if (part.match) parent.createEl('mark', { cls: 'csv-deck-match', text: part.text });
		else parent.appendText(part.text);
	}
}

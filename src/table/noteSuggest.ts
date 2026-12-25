import type { App, TFile } from 'obsidian';

import { activeWikilinkQuery, matchNoteFiles } from './viewHelpers.ts';

/**
 * Live `[[wikilink]]` autocomplete popover for cell and inspector textareas.
 *
 * Activates automatically whenever the user types `[[` before the caret,
 * ranks Vault Markdown notes via `matchNoteFiles`, and inserts `[[Note]]`
 * without stealing textarea focus.
 */
export class NoteSuggest {
	private readonly app: App;
	private readonly input: HTMLTextAreaElement;
	private readonly onInsert?: () => void;
	private readonly el: HTMLElement;
	private readonly listEl: HTMLElement;

	private shown: TFile[] = [];
	private selected = 0;
	private triggerStart: number | null = null;
	private active = false;

	private readonly onInput = (): void => this.refresh();
	private readonly onClick = (): void => this.refresh();

	constructor(app: App, input: HTMLTextAreaElement, onInsert?: () => void) {
		this.app = app;
		this.input = input;
		this.onInsert = onInsert;

		this.el = input.doc.body.createDiv({ cls: 'suggestion-container csv-deck-suggest csv-deck-note-suggest is-hidden' });
		this.listEl = this.el.createDiv({ cls: 'suggestion' });

		this.el.addEventListener('mousedown', (event) => {
			event.preventDefault();
			const target = event.targetNode;
			const item = target?.instanceOf(HTMLElement) ? target.closest<HTMLElement>('.suggestion-item') : null;
			const file = item ? this.shown[Number(item.dataset['index'])] : undefined;
			if (file) this.apply(file);
		});

		input.addEventListener('input', this.onInput);
		input.addEventListener('click', this.onClick);
		this.refresh();
	}

	isActive(): boolean {
		return this.active && this.shown.length > 0 && !this.el.hasClass('is-hidden') && !this.el.hasClass('is-offscreen');
	}

	/** Handles navigation & acceptance keys; returns true when consumed. */
	handleKeyDown(event: KeyboardEvent): boolean {
		if (!this.isActive()) return false;
		if (event.key === 'ArrowDown') {
			event.preventDefault();
			this.move(1);
			return true;
		}
		if (event.key === 'ArrowUp') {
			event.preventDefault();
			this.move(-1);
			return true;
		}
		if (event.key === 'Enter' || event.key === 'Tab') {
			const file = this.shown[this.selected];
			if (!file) return false;
			event.preventDefault();
			event.stopPropagation();
			this.apply(file);
			return true;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			this.hide();
			return true;
		}
		return false;
	}

	place(): void {
		if (!this.active) return;
		const box = this.input.getBoundingClientRect();
		const clip = this.input.closest('.csv-deck-scroll')?.getBoundingClientRect();
		this.el.toggleClass('is-offscreen', this.input.hasClass('is-offscreen') ||
			!!clip && (box.bottom < clip.top || box.top > clip.bottom || box.right < clip.left || box.left > clip.right));
		const win = this.input.win;
		const below = win.innerHeight - box.bottom;
		this.el.style.setProperty('left', `${Math.round(box.left)}px`);
		this.el.style.setProperty('min-width', `${Math.max(220, Math.round(box.width))}px`);
		if (below < 210 && box.top > below) {
			this.el.style.removeProperty('top');
			this.el.style.setProperty('bottom', `${Math.round(win.innerHeight - box.top + 2)}px`);
		} else {
			this.el.style.removeProperty('bottom');
			this.el.style.setProperty('top', `${Math.round(box.bottom + 2)}px`);
		}
	}

	destroy(): void {
		this.input.removeEventListener('input', this.onInput);
		this.input.removeEventListener('click', this.onClick);
		this.el.remove();
	}

	private refresh(): void {
		const cursor = this.input.selectionStart ?? this.input.value.length;
		const hit = activeWikilinkQuery(this.input.value, cursor);
		if (!hit) {
			this.hide();
			return;
		}

		const files = this.app.vault.getMarkdownFiles();
		this.shown = matchNoteFiles(files, hit.query, 24);
		this.triggerStart = hit.start;
		if (this.shown.length === 0) {
			this.hide();
			return;
		}

		this.active = true;
		this.selected = 0;
		this.listEl.empty();
		this.shown.forEach((file, index) => {
			const item = this.listEl.createDiv({ cls: 'suggestion-item csv-deck-note-suggest-item' });
			item.dataset['index'] = String(index);
			if (index === 0) item.addClass('is-selected');
			item.createDiv({ cls: 'csv-deck-note-suggest-title', text: file.basename });
			const folder = file.parent?.path ?? '';
			if (folder && folder !== '/') {
				item.createDiv({ cls: 'csv-deck-note-suggest-path', text: folder });
			}
		});
		this.el.removeClass('is-hidden');
		this.place();
	}

	private move(delta: 1 | -1): void {
		if (this.shown.length === 0) return;
		this.selected = (this.selected + delta + this.shown.length) % this.shown.length;
		this.listEl.querySelectorAll('.suggestion-item').forEach((item, index) => {
			item.toggleClass('is-selected', index === this.selected);
		});
		this.listEl.querySelector('.suggestion-item.is-selected')?.scrollIntoView({ block: 'nearest' });
	}

	private apply(file: TFile): void {
		const start = this.triggerStart;
		if (start === null) return;
		const cursor = this.input.selectionStart ?? this.input.value.length;
		const before = this.input.value.slice(0, start);
		const after = this.input.value.slice(cursor);
		// Avoid doubling closing brackets if the user already typed them.
		const trailing = after.startsWith(']]') ? after.slice(2) : after;
		const inserted = `[[${file.basename}]]`;
		this.input.value = `${before}${inserted}${trailing}`;
		const caret = before.length + inserted.length;
		this.input.setSelectionRange(caret, caret);
		this.hide();
		this.input.dispatchEvent(new Event('input', { bubbles: true }));
		this.onInsert?.();
	}

	private hide(): void {
		this.active = false;
		this.triggerStart = null;
		this.shown = [];
		this.el.addClass('is-hidden');
	}
}

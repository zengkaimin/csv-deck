import { matchOptions } from './fields.ts';
import { pillTone } from './viewHelpers.ts';

/** Enough to choose from without the list becoming a second table to scroll. */
const SHOWN = 50;

/**
 * The list of a column's values under a cell that is being edited.
 *
 * It belongs to the editor's textarea, which keeps the focus throughout: the
 * keys that drive the list are taken from the textarea's own keydown, and a
 * press on an item is default-prevented so the textarea is never blurred —
 * which would commit the edit before the choice was made. It is placed in the
 * document body rather than in the cell, so the table's scroll box cannot clip
 * it, and placed again whenever that box scrolls.
 */
export class CellSuggest {
	private readonly el: HTMLElement;
	private readonly listEl: HTMLElement;
	private shown: string[] = [];
	private selected = -1;
	private filtering = false;

	private readonly input: HTMLTextAreaElement;
	private readonly options: readonly string[];
	private readonly onPick: (value: string) => void;

	/** `filtering` when the editor opened on a key typed into the cell, which is already a query. */
	constructor(
		input: HTMLTextAreaElement,
		options: readonly string[],
		onPick: (value: string) => void,
		filtering = false,
	) {
		this.input = input;
		this.filtering = filtering;
		this.options = options;
		this.onPick = onPick;
		this.el = input.doc.body.createDiv({ cls: 'suggestion-container csv-deck-suggest' });
		this.listEl = this.el.createDiv({ cls: 'suggestion' });
		// On the outer box, which is what scrolls: a press on its scroll bar must
		// not take the focus from the editor either.
		this.el.addEventListener('mousedown', (event) => {
			event.preventDefault();
			const target = event.targetNode;
			const item = target?.instanceOf(HTMLElement) ? target.closest<HTMLElement>('.suggestion-item') : null;
			const value = item ? this.shown[Number(item.dataset['index'])] : undefined;
			if (value !== undefined) this.onPick(value);
		});
		input.addEventListener('input', () => {
			this.filtering = true;
			this.update();
		});
		this.update();
	}

	/**
	 * Until something is typed the whole list shows, with the cell's current
	 * value chosen so that Enter leaves it as it was. Once typing starts the
	 * list narrows to what matches and the best match is chosen, which is what
	 * makes "do" and Enter write `Done` rather than `do`. Only a value that
	 * starts with what was typed is chosen by itself: one that merely contains it
	 * is listed for the arrow keys, so typing a new `ok` never writes `Blocked`.
	 * Nor is anything chosen once the text has a line break, which no option has.
	 */
	private update(): void {
		const query = this.filtering ? this.input.value : '';
		this.shown = matchOptions(this.options, query, SHOWN);
		if (this.filtering) {
			const needle = query.trim().toLowerCase();
			const first = this.shown[0]?.toLowerCase();
			const starts = needle !== '' && !query.includes('\n') && first !== undefined && first.startsWith(needle);
			this.selected = starts ? 0 : -1;
		} else {
			this.selected = this.shown.indexOf(this.input.value);
		}
		this.listEl.empty();
		this.el.toggleClass('is-hidden', this.shown.length === 0);
		this.shown.forEach((value, index) => {
			const item = this.listEl.createDiv({ cls: 'suggestion-item csv-deck-suggest-item' });
			item.dataset['index'] = String(index);
			item.createSpan({ cls: `csv-deck-pill is-tone-${pillTone(value)}`, text: value });
			if (index === this.selected) item.addClass('is-selected');
		});
		this.place();
		this.reveal();
	}

	/**
	 * Whether the list is there to act on: showing, and beside an editor that is
	 * on screen. Hidden, it neither takes the arrow keys nor puts its choice in.
	 */
	isActive(): boolean {
		return !this.el.hasClass('is-hidden') && !this.el.hasClass('is-offscreen');
	}

	/** Whether anything has been typed since the editor opened. */
	isFiltering(): boolean {
		return this.filtering;
	}

	/** Arrow keys move the choice; Escape lets go of it so Enter writes exactly what was typed. */
	move(delta: 1 | -1): boolean {
		if (this.shown.length === 0) return false;
		const next = this.selected + delta;
		this.selected = next < -1 ? this.shown.length - 1 : next >= this.shown.length ? -1 : next;
		this.listEl.querySelectorAll('.suggestion-item').forEach((item, index) => {
			item.toggleClass('is-selected', index === this.selected);
		});
		this.reveal();
		return true;
	}

	/** The chosen value, if there is one. */
	choice(): string | null {
		return this.shown[this.selected] ?? null;
	}

	hasChoice(): boolean {
		return this.selected >= 0;
	}

	clearChoice(): void {
		this.selected = -1;
		this.listEl.querySelectorAll('.suggestion-item.is-selected').forEach((item) => item.removeClass('is-selected'));
	}

	/** Below the editor, or above it when the window has no room underneath. */
	place(): void {
		const box = this.input.getBoundingClientRect();
		// Scrolled out of the table's box, the editor is out of sight, and a list
		// left floating where it went would point at the toolbar or the status bar.
		const clip = this.input.closest('.csv-deck-scroll')?.getBoundingClientRect();
		this.el.toggleClass('is-offscreen', this.input.hasClass('is-offscreen') ||
			!!clip && (box.bottom < clip.top || box.top > clip.bottom || box.right < clip.left || box.left > clip.right));
		const win = this.input.win;
		const below = win.innerHeight - box.bottom;
		this.el.style.setProperty('left', `${Math.round(box.left)}px`);
		this.el.style.setProperty('min-width', `${Math.round(box.width)}px`);
		if (below < 200 && box.top > below) {
			this.el.style.removeProperty('top');
			this.el.style.setProperty('bottom', `${Math.round(win.innerHeight - box.top + 2)}px`);
		} else {
			this.el.style.removeProperty('bottom');
			this.el.style.setProperty('top', `${Math.round(box.bottom + 2)}px`);
		}
	}

	private reveal(): void {
		this.listEl.querySelector('.suggestion-item.is-selected')?.scrollIntoView({ block: 'nearest' });
	}

	destroy(): void {
		this.el.remove();
	}
}

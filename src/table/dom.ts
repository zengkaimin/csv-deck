/**
 * Asking what an event happened on, in a way that survives a popout window.
 *
 * `x instanceof HTMLElement` compares against the main window's constructor,
 * and an element in a popout was made by that window's own. It is an element in
 * every way that matters and an instance of nothing here — so a guard written
 * with `instanceof` quietly reads every click and keystroke in a popout as
 * having no target. Obsidian's `instanceOf` asks the element's own window.
 */

export function asElement(target: EventTarget | null): HTMLElement | null {
	const node = target as Node | null;
	return node && typeof node.instanceOf === 'function' && node.instanceOf(HTMLElement) ? node : null;
}

/** An `<input>` or a `<textarea>`: something being typed into. */
export function isTextEntry(target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement {
	const el = asElement(target);
	return el !== null && (el.instanceOf(HTMLInputElement) || el.instanceOf(HTMLTextAreaElement));
}

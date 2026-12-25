/**
 * Undo, as exact changes to the serialised file.
 *
 * Inverse operations would be much easier to get subtly wrong — undoing a column
 * delete has to restore the exact source text of every field it removed,
 * including the quoting. So a step is a change to the *text*: where the two
 * versions start to differ, what was there, and what replaced it. Applying it
 * backwards gives back the previous text exactly, the same as a snapshot would,
 * but a one-cell edit to a large file costs a few bytes instead of a copy of the
 * whole file per step.
 *
 * The stack is per open view and dies with it. Undo goes back to how the file
 * looked when the tab opened it, not further: history before that belongs to
 * whatever wrote the file, which was probably git.
 */

interface Patch<T> {
	detail?: T;
	/** Where the two texts first differ. */
	at: number;
	/** What the older text has there. */
	before: string;
	/** What the newer text has there. */
	after: string;
}

/** The smallest single span that turns `from` into `to`. */
function diff<T>(from: string, to: string, detail?: T): Patch<T> {
	const shorter = Math.min(from.length, to.length);
	let start = 0;
	while (start < shorter && from.charCodeAt(start) === to.charCodeAt(start)) start++;
	let end = 0;
	while (
		end < shorter - start &&
		from.charCodeAt(from.length - 1 - end) === to.charCodeAt(to.length - 1 - end)
	) {
		end++;
	}
	return { at: start, before: from.slice(start, from.length - end), after: to.slice(start, to.length - end), detail };
}

function replace(text: string, at: number, length: number, insert: string): string {
	return text.slice(0, at) + insert + text.slice(at + length);
}

export class History<T = never> {
	private readonly limit: number;
	/** Each takes the present text one step back. */
	private readonly past: Patch<T>[] = [];
	/** Each takes the present text one step forward again. */
	private readonly future: Patch<T>[] = [];
	/** The state the stack is currently at, so `push` knows what to record. */
	private present: string;

	constructor(initial: string, limit = 100) {
		this.present = initial;
		this.limit = limit;
	}

	/** Records a change. `next` is the document *after* it. */
	push(next: string, detail?: T): void {
		if (next === this.present) return;
		this.past.push(diff(this.present, next, detail));
		if (this.past.length > this.limit) this.past.shift();
		this.present = next;
		// A new edit after an undo abandons what was undone, the same as every
		// other editor.
		this.future.length = 0;
	}

	/** Resets the stack to a state that came from outside — a reload, or another app. */
	reset(state: string): void {
		this.past.length = 0;
		this.future.length = 0;
		this.present = state;
	}

	get canUndo(): boolean {
		return this.past.length > 0;
	}

	get canRedo(): boolean {
		return this.future.length > 0;
	}

	undo(apply?: (detail: T) => void): string | null {
		const patch = this.past.pop();
		if (patch === undefined) return null;
		this.future.push(patch);
		this.present = replace(this.present, patch.at, patch.after.length, patch.before);
		if (patch.detail !== undefined) apply?.(patch.detail);
		return this.present;
	}

	redo(apply?: (detail: T) => void): string | null {
		const patch = this.future.pop();
		if (patch === undefined) return null;
		this.past.push(patch);
		this.present = replace(this.present, patch.at, patch.before.length, patch.after);
		if (patch.detail !== undefined) apply?.(patch.detail);
		return this.present;
	}
}

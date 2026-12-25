import type { CsvDocument } from '../csv/document.ts';
import type { Column } from './viewModel.ts';

/** Row numbers only have meaning in the document and display order that produced them. */
export interface BatchSource {
	path: string;
	doc: CsvDocument;
	version: number;
	columns: readonly Column[];
	filteredRows: readonly number[];
	isFiltered: boolean;
}

export class BatchPreview {
	source: BatchSource;
	private rows?: number[];

	constructor(source: BatchSource) {
		this.source = source;
	}

	get allRows(): number[] {
		return this.rows ??= Array.from({ length: this.source.doc.rows.length - 1 }, (_, index) => index + 1);
	}

	isCurrent(next: BatchSource | null): boolean {
		const prev = this.source;
		return next !== null && next.path === prev.path && next.doc === prev.doc &&
			next.version === prev.version && next.filteredRows === prev.filteredRows && next.isFiltered === prev.isFiltered;
	}

	/** Keep the user's choices only when the same controls still mean the same thing. */
	review(next: BatchSource | null): 'ready' | 'refresh' | 'abort' {
		if (this.isCurrent(next)) return 'ready';
		const prev = this.source;
		if (!next || next.path !== prev.path || next.isFiltered !== prev.isFiltered ||
			!sameColumns(prev.columns, next.columns)) {
			return 'abort';
		}
		this.source = next;
		this.rows = undefined;
		return 'refresh';
	}
}

export function sameColumns(before: readonly Column[], after: readonly Column[]): boolean {
	return before.length === after.length && before.every((col, i) => {
		const next = after[i];
		return next && col.key === next.key && col.name === next.name && col.index === next.index &&
			col.computed?.id === next.computed?.id;
	});
}

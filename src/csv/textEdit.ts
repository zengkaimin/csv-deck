import { cellValue, type CsvDocument, type Row } from './document.ts';

/** HTML textareas expose LF even when assigned a CRLF or CR string. */
export function textareaText(text: string): string {
	return text.replace(/\r\n?/g, '\n');
}

/** Keep the original line endings on both sides of the edited span. */
export function editedText(original: string, value: string, eol = '\n'): string {
	if (original === value) return original;
	const before = textareaText(original);
	if (before === value) return original;
	if (!original.includes('\r') && eol === '\n') return value;

	let start = 0;
	const limit = Math.min(before.length, value.length);
	while (start < limit && before[start] === value[start]) start++;
	let end = 0;
	while (end < limit - start && before[before.length - 1 - end] === value[value.length - 1 - end]) end++;

	const endings = original.match(/\r\n?|\n/g) ?? [];
	const prefix = value.slice(0, start);
	const suffix = value.slice(value.length - end);
	const middle = value.slice(start, value.length - end);
	let index = 0;
	const left = prefix.replace(/\n/g, () => endings[index++] ?? eol);
	const tail = endings.length - (suffix.match(/\n/g)?.length ?? 0);
	const edit = middle.replace(/\n/g, () => index < tail ? endings[index++] ?? eol : eol);
	index = tail;
	return left + edit + suffix.replace(/\n/g, () => endings[index++] ?? eol);
}

function sameRow(a: Row | undefined, b: Row | undefined): boolean {
	return !!a && !!b && a.fields.length === b.fields.length &&
		a.fields.every((field, index) => field.value === b.fields[index]?.value);
}

/** CSV has no durable row IDs. A moved, edited or indistinguishable record needs review. */
export function canResumeEdit(before: CsvDocument, after: CsvDocument, row: number, column: number): boolean {
	if (before === after) return true;
	if (before.rows.length !== after.rows.length || !sameRow(before.rows[0], after.rows[0]) ||
		cellValue(before, row, column) !== cellValue(after, row, column)) return false;
	const target = before.rows[row];
	if (!sameRow(target, after.rows[row])) return false;
	return !before.rows.some((other, i) => i > 0 && i !== row &&
		(sameRow(other, target) || sameRow(after.rows[i], target)));
}

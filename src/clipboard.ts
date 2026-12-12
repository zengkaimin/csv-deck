import { Notice } from 'obsidian';

import { t } from './i18n.ts';

/**
 * Copies text and says so. The clipboard can refuse — the window lost focus,
 * or the platform withheld permission — and a copy that quietly did nothing is
 * worse than one that says it failed.
 */
export async function copyText(text: string, done: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		new Notice(t('copyFailedNotice'));
		return false;
	}
	new Notice(done);
	return true;
}

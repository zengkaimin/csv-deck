import type { App } from 'obsidian';
import { Modal, Platform } from 'obsidian';

import { detectLocale, t } from '../i18n.ts';

/**
 * Bilingual keyboard shortcuts cheat sheet modal (`?` or Command Palette).
 */

interface ShortcutRow {
	keys: string[];
	en: string;
	zh: string;
}

interface ShortcutSection {
	titleKey: 'shortcutsGlobal' | 'shortcutsTable' | 'shortcutsInspector' | 'shortcutsCards';
	rows: ShortcutRow[];
}

export function openShortcutsModal(app: App): void {
	new ShortcutsModal(app).open();
}

class ShortcutsModal extends Modal {
	override onOpen(): void {
		this.titleEl.setText(t('keyboardShortcuts'));
		this.contentEl.addClass('csv-deck-shortcuts-modal');

		const mod = Platform.isMacOS ? '⌘' : 'Ctrl';
		const alt = Platform.isMacOS ? '⌥' : 'Alt';
		const zh = detectLocale() === 'zh';

		const sections: ShortcutSection[] = [
			{
				titleKey: 'shortcutsGlobal',
				rows: [
					{ keys: [mod, 'F'], en: 'Search in CSV / inspector fields', zh: '搜索 CSV 或卡片字段' },
					{ keys: [mod, 'H'], en: 'Find and replace', zh: '查找与替换' },
					{ keys: [mod, 'G'], en: 'Quick jump to row', zh: '快速跳转到行' },
					{ keys: [mod, 'Shift', 'G'], en: 'Quick jump to column', zh: '快速跳转到列' },
					{ keys: [alt, '1–4'], en: 'Switch Table / Gallery / Board / Chart', zh: '切换 表格 / 画廊 / 看板 / 统计' },
					{ keys: [alt, 'I'], en: 'Toggle row details panel', zh: '打开/关闭行详情面板' },
					{ keys: [alt, 'N'], en: 'Add a new row', zh: '新增一行' },
					{ keys: [mod, 'Z'], en: 'Undo / Shift+Z to redo', zh: '撤销 / Shift+Z 重做' },
					{ keys: ['?'], en: 'Open this shortcuts guide', zh: '打开本快捷键速查' },
				],
			},
			{
				titleKey: 'shortcutsTable',
				rows: [
					{ keys: ['↑', '↓', '←', '→'], en: 'Move active cell', zh: '移动当前单元格' },
					{ keys: [mod, '↑/↓/←/→'], en: 'Jump to edge row or column', zh: '跳到首尾行/列' },
					{ keys: ['Shift', 'Arrows'], en: 'Extend cell range selection', zh: '扩展框选区域' },
					{ keys: ['Space'], en: 'Toggle checkbox or row details', zh: '切换复选框或展开行详情' },
					{ keys: ['Enter'], en: 'Edit cell (Cmd/Ctrl+Enter fills range)', zh: '编辑单元格（Mod+Enter 填充选区）' },
					{ keys: [mod, 'D'], en: 'Fill down (range or cell above)', zh: '向下填充（选区或上一行）' },
					{ keys: [mod, 'C / V'], en: 'Copy / paste TSV block', zh: '复制 / 粘贴多格数据' },
				],
			},
			{
				titleKey: 'shortcutsInspector',
				rows: [
					{ keys: ['[', ']'], en: 'Previous / next row card', zh: '上一条 / 下一条行卡片' },
					{ keys: [alt, '←/→'], en: 'Step row cards while typing', zh: '输入时也能快速切行' },
					{ keys: ['Home', 'End'], en: 'Jump to first / last row', zh: '跳到首行 / 末行' },
					{ keys: ['Esc'], en: 'Exit edit / close inspector', zh: '退出编辑或关闭详情' },
				],
			},
			{
				titleKey: 'shortcutsCards',
				rows: [
					{ keys: ['↑', '↓', '←', '→'], en: 'Navigate cards or lanes', zh: '方向键切换卡片/泳道' },
					{ keys: ['Enter'], en: 'Open card details', zh: '打开选中卡片详情' },
					{ keys: ['Shift', '←/→'], en: 'Move Kanban card across lanes', zh: '左右移动看板卡片泳道' },
				],
			},
		];

		const grid = this.contentEl.createDiv({ cls: 'csv-deck-shortcuts-grid' });
		for (const section of sections) {
			const block = grid.createDiv({ cls: 'csv-deck-shortcuts-section' });
			block.createDiv({ cls: 'csv-deck-shortcuts-heading', text: t(section.titleKey) });
			const list = block.createDiv({ cls: 'csv-deck-shortcuts-list' });
			for (const row of section.rows) {
				const item = list.createDiv({ cls: 'csv-deck-shortcut-row' });
				item.createSpan({ cls: 'csv-deck-shortcut-desc', text: zh ? row.zh : row.en });
				const keysEl = item.createDiv({ cls: 'csv-deck-shortcut-keys' });
				for (const key of row.keys) {
					keysEl.createEl('kbd', { cls: 'csv-deck-kbd', text: key });
				}
			}
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

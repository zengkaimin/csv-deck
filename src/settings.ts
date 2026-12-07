import type { App } from 'obsidian';
import { PluginSettingTab, Setting } from 'obsidian';

import { DEFAULT_SETTINGS, MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH } from './state.ts';
import type CsvDeckPlugin from './main.ts';

export class CsvDeckSettingTab extends PluginSettingTab {
	private readonly plugin: CsvDeckPlugin;

	constructor(app: App, plugin: CsvDeckPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Show row numbers')
			.setDesc(
				'The narrow column on the left, holding each row’s place in the file. With a sort active it is the only way to see where a row really lives.',
			)
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.showRowNumbers).onChange(async (value) => {
					this.plugin.settings.showRowNumbers = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Remember sorting and layout')
			.setDesc(
				'The sort, the pinned columns, the column widths and the type overrides, per file, in this plugin’s own data.json — never in the CSV and without creating extra files in your vault. Column filters, summaries and derived formulas are also stored in data.json and kept even when layout memory is off.',
			)
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.rememberViewState).onChange(async (value) => {
					this.plugin.settings.rememberViewState = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Confirm before deleting')
			.setDesc('Ask before a row or a column goes. Undo works either way.')
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.confirmDestructive).onChange(async (value) => {
					this.plugin.settings.confirmDestructive = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Default column width')
			.setDesc(
				`In pixels, for columns you have not resized. Drag a column’s right edge to change one, double-click that edge to reset it. ${MIN_COLUMN_WIDTH}–${MAX_COLUMN_WIDTH}.`,
			)
			.addSlider((slider) =>
				slider
					.setLimits(MIN_COLUMN_WIDTH, 400, 10)
					.setValue(this.plugin.settings.defaultColumnWidth)
					.onChange(async (value) => {
						this.plugin.settings.defaultColumnWidth = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Follow the file’s quoting style')
			.setDesc(
				'When a file quotes every field, quote new values too. Off means quoting only where the format requires it, which in such a file makes the edited cell stand out in the diff.',
			)
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.preserveQuoteStyle).onChange(async (value) => {
					this.plugin.settings.preserveQuoteStyle = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName('Reset all remembered view state')
			.setDesc(
				'Forgets the sorting, pinning, column widths and column types of every file. Column filters, summaries and derived formulas are kept.',
			)
			.addButton((button) =>
				button
					.setButtonText('Forget')
					.setWarning()
					.onClick(async () => {
						await this.plugin.forgetAllViewState();
						this.display();
					}),
			);

		const note = containerEl.createEl('p', { cls: 'setting-item-description csv-deck-settings-note' });
		note.setText(
			`Defaults: row numbers ${DEFAULT_SETTINGS.showRowNumbers ? 'on' : 'off'}, column width ${DEFAULT_SETTINGS.defaultColumnWidth}px. Sorting a table never writes to it, whatever these are set to.`,
		);
	}
}

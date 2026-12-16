import type { App } from 'obsidian';
import { PluginSettingTab, Setting } from 'obsidian';

import { formatSettingDefaultsNote, formatSettingWidthDesc, t } from './i18n.ts';
import { DEFAULT_SETTINGS, MIN_COLUMN_WIDTH } from './state.ts';
import type CsvDeckPlugin from './main.ts';

/** The widest default the slider offers. A column can still be dragged wider than this. */
const MAX_DEFAULT_COLUMN_WIDTH = 400;

/** Where the support button sends people. Keep in sync with manifest.json's fundingUrl. */
const SUPPORT_URL = 'https://buymeacoffee.com/zengkaimin';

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
			.setName(t('settingRowNumbersName'))
			.setDesc(t('settingRowNumbersDesc'))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.showRowNumbers).onChange(async (value) => {
					this.plugin.settings.showRowNumbers = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName(t('settingRememberName'))
			.setDesc(t('settingRememberDesc'))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.rememberViewState).onChange(async (value) => {
					this.plugin.settings.rememberViewState = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName(t('settingConfirmName'))
			.setDesc(t('settingConfirmDesc'))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.confirmDestructive).onChange(async (value) => {
					this.plugin.settings.confirmDestructive = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName(t('settingWidthName'))
			.setDesc(formatSettingWidthDesc(MIN_COLUMN_WIDTH, MAX_DEFAULT_COLUMN_WIDTH))
			.addSlider((slider) =>
				slider
					.setLimits(MIN_COLUMN_WIDTH, MAX_DEFAULT_COLUMN_WIDTH, 10)
					.setValue(this.plugin.settings.defaultColumnWidth)
					.onChange(async (value) => {
						this.plugin.settings.defaultColumnWidth = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName(t('settingQuoteName'))
			.setDesc(t('settingQuoteDesc'))
			.addToggle((toggle) =>
				toggle.setValue(this.plugin.settings.preserveQuoteStyle).onChange(async (value) => {
					this.plugin.settings.preserveQuoteStyle = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName(t('settingResetName'))
			.setDesc(t('settingResetDesc'))
			.addButton((button) =>
				button
					.setButtonText(t('settingResetBtn'))
					.setWarning()
					.onClick(async () => {
						await this.plugin.forgetAllViewState();
						this.display();
					}),
			);

		new Setting(containerEl)
			.setName(t('settingSupportName'))
			.setDesc(t('settingSupportDesc'))
			.addButton((button) =>
				button.setButtonText(t('settingSupportBtn')).onClick(() => {
					window.open(SUPPORT_URL, '_blank', 'noopener');
				}),
			);

		const note = containerEl.createEl('p', { cls: 'setting-item-description csv-deck-settings-note' });
		note.setText(formatSettingDefaultsNote(DEFAULT_SETTINGS.showRowNumbers, DEFAULT_SETTINGS.defaultColumnWidth));
	}
}

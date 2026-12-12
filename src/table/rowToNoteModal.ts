import type { App } from 'obsidian';
import { Modal, Notice, Setting, normalizePath } from 'obsidian';

import { columnLabel, formatCreateFailedNotice, formatCreatedNoteNotice, t } from '../i18n.ts';
import type { FieldFormat } from './richFields.ts';
import { buildNoteFromRow, sanitizeFileName } from './rowToNoteModel.ts';
import type { Column, TableModel } from './viewModel.ts';

/**
 * Modal & workflow for turning a single CSV row into a native Obsidian Markdown
 * note with YAML Frontmatter properties — optionally writing `[[Note]]` back
 * to a chosen column in the CSV.
 */

export interface RowToNoteModalOptions {
	model: TableModel;
	rowIndex: number;
	sourceCsvPath: string;
	fieldFormats: Readonly<Record<string, FieldFormat>>;
	readOnly: boolean;
	onLinkBack?: (columnIndex: number, wikilink: string) => void;
}

export function openRowToNoteModal(app: App, options: RowToNoteModalOptions): void {
	new RowToNoteModal(app, options).open();
}

class RowToNoteModal extends Modal {
	private readonly options: RowToNoteModalOptions;
	private noteTitle: string;
	private folderPath: string;
	private linkBackCol: number | null = null;
	private titleInputEl: HTMLInputElement | null = null;

	constructor(app: App, options: RowToNoteModalOptions) {
		super(app);
		this.options = options;
		const preview = buildNoteFromRow(options.model, options.rowIndex, {
			fieldFormats: options.fieldFormats,
			sourceCsvPath: options.sourceCsvPath,
		});
		this.noteTitle = preview.suggestedTitle;
		const slash = options.sourceCsvPath.lastIndexOf('/');
		this.folderPath = slash >= 0 ? options.sourceCsvPath.slice(0, slash) : '';
	}

	override onOpen(): void {
		this.titleEl.setText(t('createNoteTitle'));
		this.contentEl.addClass('csv-deck-clean-modal');

		new Setting(this.contentEl).setName(t('createNoteNameLabel')).addText((text) => {
			text.setValue(this.noteTitle);
			text.onChange((val) => {
				this.noteTitle = val;
			});
			this.titleInputEl = text.inputEl;
			text.inputEl.addEventListener('keydown', (event) => {
				if (event.key === 'Enter') {
					event.preventDefault();
					void this.createNote();
				}
			});
		});

		new Setting(this.contentEl).setName(t('createNoteFolderLabel')).addText((text) => {
			text.setPlaceholder('/');
			text.setValue(this.folderPath);
			text.onChange((val) => {
				this.folderPath = val.trim();
			});
		});

		const editableCols: Column[] = this.options.model.columns.filter((col) => !col.computed);
		if (!this.options.readOnly && this.options.onLinkBack && editableCols.length > 0) {
			new Setting(this.contentEl).setName(t('createNoteLinkBack')).addDropdown((dd) => {
				dd.addOption('none', t('createNoteNoLinkBack'));
				for (const col of editableCols) {
					dd.addOption(String(col.index), columnLabel(col));
				}
				dd.setValue('none');
				dd.onChange((val) => {
					this.linkBackCol = val === 'none' ? null : Number(val);
				});
			});
		}

		new Setting(this.contentEl)
			.addButton((btn) => btn.setButtonText(t('cancel')).onClick(() => this.close()))
			.addButton((btn) =>
				btn
					.setButtonText(t('createNoteCta'))
					.setCta()
					.onClick(() => void this.createNote()),
			);

		this.titleInputEl?.focus();
		this.titleInputEl?.select();
	}

	private async createNote(): Promise<void> {
		try {
			await this.writeNote();
		} catch (error) {
			console.error('[csv-deck] could not create a note from the row', error);
			new Notice(formatCreateFailedNotice(error instanceof Error ? error.message : String(error)));
		}
	}

	private async writeNote(): Promise<void> {
		const baseTitle = sanitizeFileName(this.noteTitle, `Row ${this.options.rowIndex}`);
		const folder = this.folderPath.replace(/^\/+|\/+$/g, '');
		if (folder) {
			const existingFolder = this.app.vault.getAbstractFileByPath(normalizePath(folder));
			if (!existingFolder) {
				await this.app.vault.createFolder(normalizePath(folder));
			}
		}

		let finalName = baseTitle;
		let targetPath = normalizePath(folder ? `${folder}/${finalName}.md` : `${finalName}.md`);
		let suffix = 2;
		while (this.app.vault.getAbstractFileByPath(targetPath)) {
			finalName = `${baseTitle} ${suffix++}`;
			targetPath = normalizePath(folder ? `${folder}/${finalName}.md` : `${finalName}.md`);
		}

		const generated = buildNoteFromRow(this.options.model, this.options.rowIndex, {
			fieldFormats: this.options.fieldFormats,
			sourceCsvPath: this.options.sourceCsvPath,
			customTitle: finalName,
		});

		const created = await this.app.vault.create(targetPath, generated.content);
		if (this.linkBackCol !== null && this.options.onLinkBack) {
			this.options.onLinkBack(this.linkBackCol, `[[${created.basename}]]`);
		}

		new Notice(formatCreatedNoteNotice(created.name));
		this.close();
		const leaf = this.app.workspace.getLeaf('tab');
		await leaf.openFile(created);
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

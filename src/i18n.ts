/**
 * Lightweight automatic English / Chinese localisation.
 *
 * Uses Obsidian's `getLanguage()` (injected at plugin load via `setAppLanguage`)
 * with `<html lang>` and `navigator.language` fallbacks, keeping this module
 * free of direct Obsidian runtime imports so unit tests run in plain Node.
 */

export type Locale = 'en' | 'zh';

let appLanguage: string | null = null;

export function setAppLanguage(language: string | null): void {
	appLanguage = language;
}

const MESSAGES = {
	// View switcher & toolbar
	tableView: { en: 'Table view', zh: '表格视图' },
	galleryView: { en: 'Gallery view', zh: '画廊视图' },
	boardView: { en: 'Board view', zh: '看板视图' },
	searchPlaceholder: { en: 'Search all columns…', zh: '搜索所有列…' },
	search: { en: 'Search', zh: '搜索' },
	closeSearch: { en: 'Close search', zh: '关闭搜索' },
	viewTools: { en: 'View tools', zh: '视图工具' },
	switchView: { en: 'Switch view', zh: '切换视图' },
	currentFile: { en: 'Current', zh: '当前文件' },
	addFirstRow: { en: 'Add the first row', zh: '添加第一行' },
	filterColumn: { en: 'Filter column', zh: '筛选列' },
	filterOperator: { en: 'Filter operator', zh: '筛选条件' },
	filterValue: { en: 'Filter value', zh: '筛选值' },
	fields: { en: 'Fields', zh: '字段' },
	filter: { en: 'Filter', zh: '筛选' },
	group: { en: 'Group', zh: '分组' },
	sort: { en: 'Sort', zh: '排序' },
	rowHeight: { en: 'Row height', zh: '行高' },
	addRow: { en: 'Add a row', zh: '新增一行' },
	addColumn: { en: 'Add a column at the end', zh: '在末尾新增列' },
	addDerived: { en: 'Add a column computed from the others', zh: '新增计算公式列' },
	summaryToggle: { en: 'Show a summary under each column', zh: '显示底部汇总行' },
	showInspector: { en: 'Show row details panel', zh: '打开行详情卡片' },
	hideInspector: { en: 'Hide row details panel', zh: '收起行详情卡片' },
	rowDetails: { en: 'Row details', zh: '行详情' },
	writeOrder: { en: 'Write order to file', zh: '将当前排序写入文件' },
	writeOrderTip: { en: 'Reorder the rows in the file to match this sort', zh: '按当前排序重排 CSV 文件中的行顺序' },
	close: { en: 'Close', zh: '关闭' },
	cancel: { en: 'Cancel', zh: '取消' },
	create: { en: 'Create', zh: '创建' },
	save: { en: 'Save', zh: '保存' },
	clear: { en: 'Clear', zh: '清空' },
	clearAll: { en: 'Clear all', zh: '全部清除' },
	clearSearch: { en: 'Clear search', zh: '清除搜索' },
	showAll: { en: 'Show all', zh: '全部显示' },
	hideAll: { en: 'Hide all', zh: '全部隐藏' },
	showAllColumns: { en: 'Show all columns', zh: '显示全部列' },

	// Filter builder
	filterTitle: { en: 'Filters', zh: '筛选条件' },
	addFilter: { en: 'Add filter', zh: '添加条件' },
	noFiltersYet: { en: 'No active filters. Add one to narrow rows.', zh: '暂无筛选条件，点击下方添加以筛选行。' },
	toggleHeaderFilters: { en: 'Header filter row', zh: '表头筛选行' },
	filterValuePlaceholder: { en: 'Value…', zh: '输入筛选值…' },
	opContains: { en: 'contains', zh: '包含' },
	opNotContains: { en: 'does not contain', zh: '不包含' },
	opEquals: { en: 'is', zh: '等于' },
	opNotEquals: { en: 'is not', zh: '不等于' },
	opGt: { en: '>', zh: '大于' },
	opGte: { en: '>=', zh: '大于等于' },
	opLt: { en: '<', zh: '小于' },
	opLte: { en: '<=', zh: '小于等于' },
	opIsEmpty: { en: 'is empty', zh: '为空' },
	opIsNotEmpty: { en: 'is not empty', zh: '不为空' },
	customExpression: { en: 'Expression', zh: '表达式' },

	// Fields picker
	findField: { en: 'Find a field…', zh: '查找字段…' },
	noMatchingFields: { en: 'No matching fields.', zh: '没有匹配的字段。' },

	// Row inspector & card
	moreOptions: { en: 'More options', zh: '更多操作' },
	closeRowDetails: { en: 'Close row details', zh: '关闭行详情' },
	prevRow: { en: 'Previous row', zh: '上一行' },
	nextRow: { en: 'Next row', zh: '下一行' },
	prevShort: { en: 'Prev', zh: '上一条' },
	nextShort: { en: 'Next', zh: '下一条' },
	copyRow: { en: 'Copy row', zh: '复制整行' },
	copyValue: { en: 'Copy value', zh: '复制内容' },
	editUrl: { en: 'Edit URL', zh: '编辑链接' },
	openLink: { en: 'Open link', zh: '打开链接' },
	pickOption: { en: 'Choose option', zh: '选择标签' },
	newOption: { en: 'Custom value…', zh: '输入自定义值…' },
	findFieldMenu: { en: 'Find a field', zh: '查找字段' },
	hideFieldSearch: { en: 'Hide field search', zh: '收起字段搜索' },
	showEmptyFields: { en: 'Show empty fields', zh: '显示空字段' },
	hideEmptyFields: { en: 'Hide empty fields', zh: '隐藏空字段' },
	expandCard: { en: 'Expand to centre card', zh: '放大为居中卡片' },
	dockCard: { en: 'Dock to right side', zh: '停靠到右侧栏' },
	hiddenInTable: { en: 'Hidden', zh: '表格已隐藏' },
	hiddenInTableTip: { en: 'Hidden in the table', zh: '此列在表格视图中已隐藏' },
	formulaBadge: { en: 'Formula', zh: '公式' },
	emptyPlaceholder: { en: 'Empty', zh: '空' },
	hiddenByFilter: { en: 'Hidden by filter', zh: '已被当前筛选隐藏' },
	filteredBadge: { en: 'Filtered', zh: '已筛选' },
	copiedRowNotice: { en: 'Copied row details.', zh: '已复制整行内容。' },
	copyFailedNotice: { en: 'Could not copy to clipboard.', zh: '无法复制到剪贴板。' },
	noColumnsYet: { en: 'This file has no columns yet.', zh: '当前文件还没有任何列。' },
	selectRowPrompt: { en: 'Select a row to inspect its fields.', zh: '点击任意行以查看全部字段。' },
	allFieldsEmpty: { en: 'All fields in this row are empty.', zh: '这一行的所有字段均为空。' },
	noFieldsMatch: { en: 'No fields match that filter.', zh: '没有匹配的字段。' },

	// Create row modal
	newRowTitle: { en: 'New row', zh: '新增记录' },
	addRowCta: { en: 'Add row', zh: '添加记录' },
	rowAddedNotice: { en: 'Row added.', zh: '已新增一行。' },

	// Board view
	boardGroupBy: { en: 'Board column', zh: '看板分组列' },
	boardEmptyColumn: { en: 'Uncategorised', zh: '未分类' },
	boardAddCard: { en: 'Add card', zh: '添加卡片' },
	boardNoColumns: { en: 'Add at least one column to use Board view.', zh: '至少需要一列才能使用看板视图。' },
	boardReadOnlyDrag: { en: 'This file is read-only.', zh: '当前文件为只读，无法拖拽修改。' },

	// Gallery & table empty states
	fileEmpty: { en: 'This file is empty.', zh: '当前文件为空。' },
	startTable: { en: 'Start a table', zh: '创建表格' },
	allColumnsHidden: { en: 'All columns are hidden in this view.', zh: '当前视图已隐藏全部列。' },
	noRowsMatch: { en: 'No rows match.', zh: '没有匹配的行。' },
	headerOnly: { en: 'This file has a header row and nothing else.', zh: '文件目前只有表头行，尚无数据。' },
	inspectRow: { en: 'Inspect row', zh: '查看行卡片' },

	// Density labels
	densityCompact: { en: 'Short (1 line)', zh: '紧凑（1 行）' },
	densityMedium: { en: 'Medium (2 lines)', zh: '中等（2 行）' },
	densityTall: { en: 'Tall (4 lines)', zh: '较高（4 行）' },
	densityExtra: { en: 'Extra tall (6 lines)', zh: '超高（6 行）' },

	// Menus
	noGrouping: { en: 'No grouping', zh: '取消分组' },
	collapseAllGroups: { en: 'Collapse all groups', zh: '全部折叠' },
	expandAllGroups: { en: 'Expand all groups', zh: '全部展开' },
	clearSort: { en: 'Clear sort', zh: '清除排序' },
	sortByColumn: { en: 'Sort by column', zh: '按列排序' },
	displayAsPills: { en: 'Display as pills', zh: '以彩色标签显示' },
	groupByColumn: { en: 'Group by this column', zh: '按此列分组' },
	hideColumn: { en: 'Hide column', zh: '隐藏此列' },
	autoFitWidth: { en: 'Auto-fit column width', zh: '自适应列宽' },
	resetWidth: { en: 'Reset column width', zh: '重置列宽' },
	selectedLabel: { en: 'Selected', zh: '已选' },
	sumLabel: { en: 'Sum', zh: '求和' },
	avgLabel: { en: 'Avg', zh: '均值' },
	delimComma: { en: 'comma separated', zh: '逗号分隔' },
	delimSemicolon: { en: 'semicolon separated', zh: '分号分隔' },
	delimTab: { en: 'tab separated', zh: '制表符分隔' },
	delimPipe: { en: 'pipe separated', zh: '竖线分隔' },

	// Native menus & file actions
	browseCsvData: { en: 'Browse CSV data', zh: '浏览 CSV 数据' },
	browseCsvPlaceholder: { en: 'Search by name or path…', zh: '搜索 CSV 文件名或路径…' },
	csvVaultRoot: { en: 'Vault root', zh: '仓库根目录' },
	csvNoResults: {
		en: 'No matching CSV files.\nTry part of a name or path.',
		zh: '没有匹配的 CSV 文件\n试试更短的文件名或目录名。',
	},
	csvSelectFile: { en: 'Select', zh: '选择' },
	csvOpenFile: { en: 'Open', zh: '打开' },
	noCsvFiles: { en: 'No CSV files found in this vault.', zh: '当前库中没有找到 CSV 文件。' },
	newCsvFile: { en: 'New CSV file', zh: '新建 CSV 表格' },
	newCsvNameLabel: { en: 'File name', zh: '文件名' },
	newCsvDefaultName: { en: 'Untitled', zh: '未命名表格' },
	copyAsMarkdown: { en: 'Copy as Markdown table', zh: '复制为 Markdown 表格' },
	copyFilteredMarkdown: { en: 'Copy filtered rows as Markdown', zh: '复制筛选结果为 Markdown' },
	exportFilteredCsv: { en: 'Export filtered rows to new CSV…', zh: '导出筛选结果为新 CSV…' },
	exportFilteredTitle: { en: 'Export filtered rows', zh: '导出筛选结果' },
	exportFilteredCta: { en: 'Export', zh: '导出' },
	exportCsvShort: { en: 'Export CSV', zh: '导出 CSV' },
	openInCsvDeck: { en: 'Open in CSV Deck', zh: '在 CSV Deck 中打开' },
	fillDownCommand: { en: 'Fill down', zh: '向下填充' },
	openImageTip: { en: 'Click to open full image', zh: '点击查看大图' },
	editAsText: { en: 'Edit as plain text', zh: '以纯文本编辑' },
	backToTable: { en: 'Back to table view', zh: '返回表格视图' },
	clearFilters: { en: 'Clear all filters', zh: '清除所有筛选' },
	copiedMarkdownNotice: { en: 'Copied as a Markdown table.', zh: '已复制为 Markdown 表格。' },
	nothingToUndo: { en: 'Nothing left to undo in this file.', zh: '当前文件没有可撤销的操作。' },
	noMarkdownTableHere: { en: 'No Markdown table here.', zh: '光标所在位置没有 Markdown 表格。' },

	// Find & Replace
	findAndReplace: { en: 'Find and replace…', zh: '查找并替换…' },
	findAndReplaceTitle: { en: 'Find and replace', zh: '查找并替换' },
	findLabel: { en: 'Find', zh: '查找内容' },
	findPlaceholder: { en: 'Text to find…', zh: '输入要查找的文本…' },
	replaceLabel: { en: 'Replace with', zh: '替换为' },
	replacePlaceholder: { en: 'Replacement text…', zh: '输入替换后的文本（留空则删除）…' },
	scopeColumnLabel: { en: 'Column', zh: '作用列' },
	allColumnsOption: { en: 'All editable columns', zh: '全部可编辑列' },
	caseSensitiveLabel: { en: 'Match case', zh: '区分大小写' },
	filteredOnlyLabel: { en: 'Filtered rows only', zh: '仅替换当前筛选出的行' },
	replaceAllCta: { en: 'Replace all', zh: '全部替换' },
	noMatchesFound: { en: 'No matches found.', zh: '未找到匹配内容。' },
	enterFindText: { en: 'Enter text to search for.', zh: '请输入要查找的内容。' },

	// Quick Jump
	jumpToRow: { en: 'Jump to row…', zh: '快速跳转到行…' },
	jumpToColumn: { en: 'Jump to column…', zh: '快速跳转到列…' },
	jumpRowPlaceholder: { en: 'Type to jump to any visible row…', zh: '输入关键词或行号快速跳转…' },
	jumpColPlaceholder: { en: 'Type to jump to any column…', zh: '输入列名快速跳转…' },

	// Column & Row Context Menus
	sortAscending: { en: 'Sort ascending', zh: '升序排列' },
	sortDescending: { en: 'Sort descending', zh: '降序排列' },
	thenSortAsc: { en: 'Then by this, ascending', zh: '次级升序排列' },
	thenSortDesc: { en: 'Then by this, descending', zh: '次级降序排列' },
	removeFromSort: { en: 'Remove from sort', zh: '从此列移除排序' },
	sortColumnAs: { en: 'Column type', zh: '列数据类型' },
	typeAuto: { en: 'Auto', zh: '自动识别' },
	typeText: { en: 'Text', zh: '文本' },
	typeNumber: { en: 'Number', zh: '数字' },
	typeDate: { en: 'Date', zh: '日期' },
	typeBoolean: { en: 'Boolean', zh: '布尔值' },
	pinUpToHere: { en: 'Pin up to this column', zh: '固定到此列' },
	unpinFromHere: { en: 'Unpin from here', zh: '取消固定此列及之后' },
	editFormula: { en: 'Edit formula…', zh: '编辑公式…' },
	removeDerived: { en: 'Remove derived column', zh: '删除计算列' },
	renameColumnMenu: { en: 'Rename column…', zh: '重命名列…' },
	insertColLeft: { en: 'Insert column left…', zh: '在左侧插入列…' },
	insertColRight: { en: 'Insert column right…', zh: '在右侧插入列…' },
	moveColLeft: { en: 'Move left', zh: '向左移动' },
	moveColRight: { en: 'Move right', zh: '向右移动' },
	deleteColumnMenu: { en: 'Delete column', zh: '删除此列' },
	aboveBelowInFile: { en: 'Above and below mean in the file', zh: '“上方/下方”指原文件行顺序' },
	insertRowAbove: { en: 'Insert row above', zh: '在上方插入行' },
	insertRowBelow: { en: 'Insert row below', zh: '在下方插入行' },
	duplicateRow: { en: 'Duplicate row', zh: '复制该行' },
	deleteRowMenu: { en: 'Delete row', zh: '删除此行' },
	deleteCta: { en: 'Delete', zh: '删除' },
	renameCta: { en: 'Rename', zh: '重命名' },
	insertCta: { en: 'Insert', zh: '插入' },
	addCta: { en: 'Add', zh: '添加' },

	// Dialogs & Prompts
	newColumnTitle: { en: 'New column', zh: '新增列' },
	renameColumnTitle: { en: 'Rename column', zh: '重命名列' },
	headerLabel: { en: 'Header', zh: '列名' },
	ambiguousHeader: {
		en: 'This name conflicts with a column, saved settings or a formula. Choose a different name.',
		zh: '新列名与已有列、保存的设置或公式冲突。请换一个名称。',
	},
	missingColumn: { en: 'Missing column', zh: '列已失效' },
	duplicateFormulaTarget: {
		en: 'Undo restored duplicate headers. Formulas now use the first matching column. Redo restores the distinct references.',
		zh: '撤销后出现同名列，公式暂按第一列计算。重做可恢复原来的引用。',
	},
	draftConflict: {
		en: 'The file changed. Your draft is kept in this tab only.',
		zh: '文件已变化，草稿仅保留在当前标签页。请核对后复制。',
	},
	draftValue: { en: 'Your draft', zh: '你的草稿' },
	currentValue: { en: 'Now at this position', zh: '当前位置的内容' },
	copyDraft: { en: 'Copy draft', zh: '复制草稿' },
	dismissDraft: { en: 'Discard draft', zh: '丢弃草稿' },
	draftCopied: { en: 'Draft copied.', zh: '草稿已复制。' },
	missingFilter: {
		en: 'A filtered column is missing. Remove its filter or restore the column to see matching rows.',
		zh: '找不到筛选所用的列。请移除失效条件或恢复该列后再查看结果。',
	},
	newDerivedTitle: { en: 'New derived column', zh: '新增计算公式列' },
	editDerivedTitle: { en: 'Edit derived column', zh: '编辑计算公式列' },
	computedDefaultName: { en: 'Computed', zh: '计算列' },
	formulaColumnName: { en: 'Column name', zh: '列名称' },
	formulaLabel: { en: 'Formula', zh: '公式' },
	formulaDesc: {
		en: 'Columns go in brackets. Nothing here is ever written to the CSV.',
		zh: '使用 [列名] 引用字段，计算结果仅在视图展示，绝不修改原 CSV 文件。',
	},
	formulaHelpTitle: { en: 'Columns and functions', zh: '可用列与函数参考' },
	formulaClickToInsert: { en: 'Click a column to insert it.', zh: '点击列名即可插入到公式中。' },
	formulaNoNamedCols: { en: 'This file has no named columns yet.', zh: '当前文件还没有命名的列。' },
	startTableTitle: { en: 'Start a table', zh: '创建表格' },
	startTableLabel: { en: 'Column names, separated by commas', zh: '输入列名（用英文逗号分隔）' },
	writeSortTitle: { en: 'Write this sort into the file', zh: '将当前排序写入文件' },
	writeSortCta: { en: 'Write it', zh: '确认写入' },
	alreadyInOrderNotice: { en: 'The file is already in that order.', zh: '文件本身已按该顺序排列。' },
	staleWrite: {
		en: 'The table changed. No CSV changes were applied. Reopen the action to try again.',
		zh: '表格已变化，本次操作未写入 CSV。请重新打开并确认。',
	},
	reviewBatch: {
		en: 'The table changed. Review the updated preview and confirm again.',
		zh: '表格已变化，预览已刷新。请核对后重新确认。',
	},
	computedCellNotice: {
		en: 'This column is computed. Edit its formula from the column menu.',
		zh: '这是计算公式列，请右键表头编辑公式。',
	},
	rowNumbersTip: {
		en: 'Row numbers are places in the file, not on screen',
		zh: '行号代表该行在原 CSV 文件中的真实位置',
	},
	filterInputPlaceholder: { en: 'Filter…', zh: '筛选…' },
	unnamedColumn: { en: 'Unnamed column', zh: '未命名列' },
	computedNeverWritten: { en: 'Computed, never written to the file', zh: '公式计算列，不写入原文件' },
	typeSetByYou: { en: 'set by you', zh: '手动指定' },
	filterHelp: {
		en: 'Text to look for, or an expression:\n> 80 · >= 80 · < 2026-01-01 · = done · != done\n10..20 · 2026-01-01..2026-06-30 · 80.. · ..80\nis empty · is not empty · /^a.*z$/ · !done\nJoin them with and, or, or a comma.',
		zh: '输入关键词或筛选表达式：\n> 80 · >= 80 · < 2026-01-01 · = 完成 · != 完成\n10..20 · 2026-01-01..2026-06-30 · 80.. · ..80\nis empty（为空）· is not empty（非空）· /^a.*z$/ · !文本\n可用 and、or 或逗号组合多个条件。',
	},
	filterNotApplied: { en: 'This filter is not being applied.', zh: '该筛选表达式有误，当前未生效。' },
	readOnlyNotice: {
		en: 'This file could not be verified for byte-for-byte round-trip. Editing is disabled so nothing is altered — use "Edit as plain text" to inspect or repair it.',
		zh: '该文件未能通过字节级往返校验，已自动开启只读保护。可点击右上角「以纯文本编辑」查看或修复。',
	},

	// Summaries
	summaryNone: { en: 'None', zh: '无汇总' },
	summaryCount: { en: 'Count all', zh: '总行数' },
	summaryFilled: { en: 'Count values', zh: '非空数' },
	summaryEmpty: { en: 'Count empty', zh: '空值数' },
	summaryUnique: { en: 'Count unique', zh: '去重数' },
	summaryPercentFilled: { en: 'Percent filled', zh: '填充率' },
	summaryPercentEmpty: { en: 'Percent empty', zh: '空值率' },
	summarySum: { en: 'Sum', zh: '求和' },
	summaryAverage: { en: 'Average', zh: '平均值' },
	summaryMedian: { en: 'Median', zh: '中位数' },
	summaryMin: { en: 'Minimum', zh: '最小值' },
	summaryMax: { en: 'Maximum', zh: '最大值' },
	summaryRange: { en: 'Range', zh: '极差' },
	summaryShortCount: { en: 'All', zh: '行数' },
	summaryShortFilled: { en: 'Values', zh: '非空' },
	summaryShortEmpty: { en: 'Empty', zh: '空值' },
	summaryShortUnique: { en: 'Unique', zh: '去重' },
	summaryShortPercentFilled: { en: 'Filled', zh: '填充' },
	summaryShortPercentEmpty: { en: 'Empty', zh: '空率' },
	summaryShortSum: { en: 'Sum', zh: '求和' },
	summaryShortAverage: { en: 'Avg', zh: '均值' },
	summaryShortMedian: { en: 'Median', zh: '中位' },
	summaryShortMin: { en: 'Min', zh: '最小' },
	summaryShortMax: { en: 'Max', zh: '最大' },
	summaryShortRange: { en: 'Range', zh: '极差' },

	// Settings
	settingRowNumbersName: { en: 'Show row numbers', zh: '显示左侧行号' },
	settingRowNumbersDesc: {
		en: 'The narrow column on the left, holding each row’s place in the file. With a sort active it is the only way to see where a row really lives.',
		zh: '在表格最左侧显示每行在原 CSV 文件中的真实行号；开启排序后也能清楚知道每一行的原始位置。',
	},
	settingRememberName: { en: 'Remember sorting and layout', zh: '记住排序与视图布局' },
	settingRememberDesc: {
		en: 'Stores sort order, pinned columns, column widths and type overrides per file inside this plugin’s data.json — never touching the CSV or creating extra files in your vault. Filters, summaries and derived formulas are also kept in data.json.',
		zh: '将每个 CSV 的排序、固定列、列宽与类型覆盖保存在插件自身的 data.json 中，绝不修改 CSV 也不在库里生成附属文件。筛选、汇总与公式列同样保存在 data.json。',
	},
	settingConfirmName: { en: 'Confirm before deleting', zh: '删除前弹出确认框' },
	settingConfirmDesc: {
		en: 'Ask before a row or a column is deleted. Undo works either way.',
		zh: '删除行、列或将排序写入文件前进行二次确认（无论是否开启均支持 Cmd/Ctrl+Z 撤销）。',
	},
	settingWidthName: { en: 'Default column width', zh: '默认列宽' },
	settingQuoteName: { en: 'Follow the file’s quoting style', zh: '沿用原文件引号风格' },
	settingQuoteDesc: {
		en: 'When a file quotes every field, quote new values too. Off means quoting only where CSV syntax requires it.',
		zh: '若原文件所有字段都带引号，新增/编辑值时也保持全引号；关闭则仅在包含逗号/换行/引号时加引号。',
	},
	settingResetName: { en: 'Reset all remembered view state', zh: '重置全部已记忆的视图布局' },
	settingResetDesc: {
		en: 'Forgets sorting, pinning, column widths and column types for every file. Column filters, summaries and derived formulas are kept.',
		zh: '清除所有文件的排序、固定列、列宽和列类型记忆；列筛选、汇总与计算公式列会被保留。',
	},
	settingResetBtn: { en: 'Reset', zh: '重置' },
	settingSupportName: { en: 'Support development', zh: '支持开发' },
	settingSupportDesc: {
		en: 'CSV Deck is free and maintained in spare time. If it saves you some work, you can buy me a coffee — completely optional.',
		zh: 'CSV Deck 免费且利用业余时间维护。如果它帮到了你，可以请我喝杯咖啡，完全自愿。',
	},
	settingSupportBtn: { en: 'Buy me a coffee', zh: '请我喝杯咖啡' },

	// Chart view
	chartView: { en: 'Chart view', zh: '统计视图' },

	// Rich field formats & option colors
	fieldDisplayMenu: { en: 'Field format', zh: '富字段样式' },
	formatPlain: { en: 'Plain text', zh: '普通文本' },
	formatMultiSelect: { en: 'Multi-select tags', zh: '多选彩色标签' },
	formatRating: { en: 'Star rating (1–5)', zh: '星级评分（1–5）' },
	formatProgress: { en: 'Progress bar (%)', zh: '进度条（%）' },
	formatCurrency: { en: 'Currency ($ / ¥)…', zh: '货币金额（$/¥）…' },
	formatPercent: { en: 'Percentage (%)', zh: '百分比（%）' },
	currencySymbolTitle: { en: 'Currency symbol', zh: '设置货币符号' },
	currencySymbolLabel: { en: 'Symbol (e.g. $, ¥, €)', zh: '符号（如 $、¥、€）' },
	pinOptionColor: { en: 'Pin tag colour', zh: '固定标签颜色' },
	resetOptionColor: { en: 'Auto colour', zh: '恢复自动配色' },
	multiSelectHint: { en: 'Choose tags', zh: '选择标签' },
	addTag: { en: 'Add custom tag…', zh: '添加新标签…' },
	editRawText: { en: 'Edit as text…', zh: '以纯文本编辑…' },

	// Conditional formatting
	conditionalRules: { en: 'Color rules', zh: '条件高亮' },
	conditionalRulesTitle: { en: 'Conditional highlighting', zh: '条件格式高亮规则' },
	addRule: { en: 'Add rule', zh: '添加规则' },
	noRulesYet: {
		en: 'No rules yet. Highlight cells or full rows automatically when values match.',
		zh: '暂无规则。可按数值或文本条件自动高亮单元格或整行（绝不修改原 CSV）。',
	},
	ruleScopeCell: { en: 'Cell', zh: '单元格' },
	ruleScopeRow: { en: 'Row', zh: '整行' },
	toneAccent: { en: 'Blue', zh: '蓝' },
	toneGreen: { en: 'Green', zh: '绿' },
	toneAmber: { en: 'Amber', zh: '橙' },
	toneRed: { en: 'Red', zh: '红' },
	tonePurple: { en: 'Purple', zh: '紫' },
	tonePink: { en: 'Pink', zh: '粉' },
	toneCyan: { en: 'Cyan', zh: '青' },
	toneSlate: { en: 'Slate', zh: '灰' },

	// Chart / Pivot view
	chartGroupBy: { en: 'Group by', zh: '分组维度' },
	chartMetric: { en: 'Metric', zh: '统计指标' },
	chartValueCol: { en: 'Value column', zh: '数值列' },
	chartMetricCount: { en: 'Count rows', zh: '行数计数' },
	chartMetricSum: { en: 'Sum', zh: '求和' },
	chartMetricAvg: { en: 'Average', zh: '平均值' },
	chartMetricMin: { en: 'Minimum', zh: '最小值' },
	chartMetricMax: { en: 'Maximum', zh: '最大值' },
	chartTypeBar: { en: 'Bar', zh: '柱状图' },
	chartTypeLine: { en: 'Line', zh: '折线图' },
	chartTypePie: { en: 'Pie', zh: '饼图' },
	chartSortValue: { en: 'Sort by value', zh: '按数值降序' },
	chartSortLabel: { en: 'Sort by name', zh: '按名称排序' },
	chartKpiRows: { en: 'Visible rows', zh: '当前样本行数' },
	chartKpiGroups: { en: 'Groups', zh: '分组数量' },
	chartKpiTotal: { en: 'Total', zh: '指标汇总' },
	chartKpiTop: { en: 'Top group', zh: '排名第一' },
	chartClickToFilter: { en: 'Click any row below to filter the table', zh: '点击下方任意分组可快速筛选表格' },
	chartBreakdownTitle: { en: 'Group breakdown', zh: '分组明细（点击筛选）' },
	copyMermaid: { en: 'Copy Mermaid', zh: '复制 Mermaid' },
	copiedMermaidNotice: { en: 'Copied Mermaid chart block to clipboard.', zh: '已复制 Mermaid 图表代码块，可直接粘贴到笔记中。' },
	chartPieNoPositive: {
		en: 'Pie charts require positive values. Switch to Bar or Line to view this metric.',
		zh: '饼图仅支持正数值，请切换为柱状图或折线图查看当前指标。',
	},
	chartRenderError: { en: 'Could not render chart with Obsidian Mermaid/Pele.', zh: '调用 Obsidian 图表引擎渲染失败。' },
	chartOther: { en: 'Other', zh: '其他' },
	chartEmpty: { en: '(Empty)', zh: '（空）' },

	// Quick cell filters & active chips
	filterByValue: { en: 'Filter by this value', zh: '仅看此值' },
	excludeValue: { en: 'Exclude this value', zh: '排除此值' },
	clearAllFilters: { en: 'Clear all', zh: '清空' },

	// Data hygiene (dedupe, bulk edit, trim)
	removeDuplicates: { en: 'Remove duplicate rows…', zh: '去重（删除重复行）…' },
	dedupeTitle: { en: 'Remove duplicate rows', zh: '去除重复行' },
	dedupeByColumn: { en: 'Compare by', zh: '去重依据' },
	dedupeEntireRow: { en: 'Entire row (all columns)', zh: '整行完全一致' },
	dedupeKeep: { en: 'Keep', zh: '保留策略' },
	dedupeKeepFirst: { en: 'First occurrence', zh: '保留首次出现' },
	dedupeKeepLast: { en: 'Last occurrence', zh: '保留最后出现' },
	dedupeScope: { en: 'Scope', zh: '去重范围' },
	dedupeScopeAll: { en: 'All rows', zh: '全部行' },
	dedupeScopeFiltered: { en: 'Filtered rows only', zh: '仅当前筛选结果' },
	dedupeIgnoreCase: { en: 'Ignore case & surrounding spaces', zh: '忽略大小写与首尾空格' },
	dedupeNoDupes: { en: 'No duplicate rows found.', zh: '未发现重复行。' },
	dedupeCta: { en: 'Remove duplicates', zh: '删除重复行' },
	trimColumn: { en: 'Trim whitespace', zh: '去除首尾空格' },
	trimNothingNotice: { en: 'No leading or trailing spaces to trim in this column.', zh: '该列没有多余的首尾空格。' },
	bulkEditRows: { en: 'Bulk edit selected rows…', zh: '批量修改选中行…' },
	bulkEditTitle: { en: 'Bulk edit rows', zh: '批量修改选中行' },
	bulkEditColumn: { en: 'Column to update', zh: '要修改的列' },
	bulkEditValue: { en: 'New value', zh: '新值（留空则清空）' },
	bulkEditCta: { en: 'Apply to rows', zh: '批量写入' },

	// Row to Markdown note
	createNoteFromRow: { en: 'Create note from row…', zh: '转为 Markdown 笔记…' },
	createNoteTitle: { en: 'Create Markdown note from row', zh: '从当前行生成笔记' },
	createNoteNameLabel: { en: 'Note title', zh: '笔记标题' },
	createNoteFolderLabel: { en: 'Folder', zh: '存放目录' },
	createNoteLinkBack: { en: 'Write [[link]] back to column', zh: '将 [[笔记链接]] 写回本行' },
	createNoteNoLinkBack: { en: 'Do not modify CSV', zh: '不修改原 CSV' },
	createNoteCta: { en: 'Create & open', zh: '创建并打开' },

	// Shortcuts cheat sheet & status copy
	keyboardShortcuts: { en: 'Keyboard shortcuts', zh: '快捷键速查' },
	shortcutsGlobal: { en: 'Global', zh: '全局' },
	shortcutsTable: { en: 'Table grid', zh: '表格视图' },
	shortcutsInspector: { en: 'Row detail card', zh: '行详情卡片' },
	shortcutsCards: { en: 'Gallery & Board', zh: '画廊与看板' },
	clickToCopyStat: { en: 'Click to copy selection stats', zh: '点击复制选区统计' },
	copiedStatNotice: { en: 'Copied stats to clipboard.', zh: '已复制统计结果。' },

	// Command palette
	cmdNewCsv: { en: 'Create new CSV file', zh: '新建 CSV 文件' },
	cmdTableToCsv: { en: 'Convert Markdown table to a CSV file', zh: '将 Markdown 表格转换为 CSV 文件' },
	cmdAddRow: { en: 'Add a new row', zh: '新增一行' },
	cmdSearch: { en: 'Search in current CSV', zh: '在当前 CSV 中搜索' },
	cmdFindReplace: { en: 'Find and replace', zh: '查找与替换' },
	cmdRemoveDuplicates: { en: 'Remove duplicate rows', zh: '删除重复行' },
	cmdShortcuts: { en: 'Show keyboard shortcuts', zh: '显示快捷键速查' },
	cmdFillDown: { en: 'Fill down', zh: '向下填充' },
	cmdJumpRow: { en: 'Jump to row', zh: '跳转到行' },
	cmdJumpColumn: { en: 'Jump to column', zh: '跳转到列' },
	cmdExportFiltered: { en: 'Export filtered rows to new CSV', zh: '将筛选结果导出为新 CSV' },
	cmdCopyFilteredMarkdown: { en: 'Copy filtered rows as Markdown', zh: '将筛选结果复制为 Markdown' },
	cmdTableView: { en: 'Switch to table view', zh: '切换到表格视图' },
	cmdGalleryView: { en: 'Switch to gallery view', zh: '切换到画廊视图' },
	cmdBoardView: { en: 'Switch to board view', zh: '切换到看板视图' },
	cmdChartView: { en: 'Switch to chart view', zh: '切换到图表视图' },
	cmdConditional: { en: 'Conditional highlighting', zh: '条件高亮' },
	cmdToggleGallery: { en: 'Toggle between table and gallery view', zh: '在表格与画廊视图间切换' },
	cmdToggleInspector: { en: 'Toggle row details panel', zh: '打开或收起行详情面板' },
	cmdClearFilters: { en: 'Clear all filters', zh: '清除全部筛选' },
	cmdCopyMarkdown: { en: 'Copy as Markdown table', zh: '复制为 Markdown 表格' },
	cmdToggleSource: { en: 'Toggle between the table and the plain text', zh: '在表格与纯文本间切换' },

	// Things that did not work, said out loud
	editingOffNotice: { en: 'Editing is off for this file.', zh: '此文件处于只读保护状态，无法编辑。' },
	editingOffCutNotice: {
		en: 'Editing is off for this file, so the cells were copied but not cleared.',
		zh: '此文件处于只读保护状态，单元格已复制但未清空。',
	},
	saveDataFailedNotice: {
		en: 'CSV Deck could not save its view settings. Your CSV files are not affected.',
		zh: 'CSV Deck 无法保存视图设置，CSV 文件本身不受影响。',
	},
	csvUnclosedQuote: {
		en: 'A quoted field is never closed — everything after it is read as one cell.',
		zh: '有一个带引号的字段没有闭合，其后的内容全部被读成了一个单元格。',
	},
} as const;

export type MessageKey = keyof typeof MESSAGES;

export function detectLocale(override?: string | null): Locale {
	if (override !== undefined && override !== null) {
		return override.toLowerCase().startsWith('zh') ? 'zh' : 'en';
	}
	const docLang = typeof document !== 'undefined' ? document.documentElement?.lang : '';
	const navLang = typeof navigator !== 'undefined' ? navigator.language : '';
	const raw = appLanguage || docLang || navLang || 'en';
	return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export function t(key: MessageKey, override?: string | null): string {
	return MESSAGES[key][detectLocale(override)];
}

export function formatMatchCount(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `${count} 条匹配`;
	return count === 1 ? '1 match' : `${count} matches`;
}

export function formatCsvFileCount(count: number, limit: number, override?: string | null): string {
	const zh = detectLocale(override) === 'zh';
	if (count > limit) {
		return zh ? `显示 ${limit} / ${count} 个 CSV 文件` : `Showing ${limit} of ${count} CSV files`;
	}
	return zh ? `${count} 个 CSV 文件` : count === 1 ? '1 CSV file' : `${count} CSV files`;
}

export function formatRowCount(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `${count} 行`;
	return count === 1 ? '1 row' : `${count} rows`;
}

export function formatColCount(count: number, total?: number, override?: string | null): string {
	const zh = detectLocale(override) === 'zh';
	if (total !== undefined && count < total) {
		return zh ? `${count} / ${total} 列` : `${count} of ${total} columns`;
	}
	return zh ? `${count} 列` : count === 1 ? '1 column' : `${count} columns`;
}

export function formatHiddenCount(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已隐藏 ${count} 列`;
	return `${count} hidden`;
}

export function formatFilterCount(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `${count} 项筛选`;
	return `${count} ${count === 1 ? 'filter' : 'filters'}`;
}

export function formatSortCount(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `${count} 项排序`;
	return `${count} ${count === 1 ? 'sort' : 'sorts'}`;
}

export function formatEmptyFieldsToggle(hiddenCount: number, override?: string | null): string {
	const zh = detectLocale(override) === 'zh';
	if (hiddenCount > 0) {
		if (zh) return `展开 ${hiddenCount} 个空字段`;
		return hiddenCount === 1 ? 'Show 1 empty field' : `Show ${hiddenCount} empty fields`;
	}
	return zh ? '收起空字段' : 'Hide empty fields';
}

export function formatMoreFields(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `还有 ${count} 个字段`;
	return count === 1 ? '+1 more field' : `+${count} more fields`;
}

export function formatFieldsShown(visible: number, total: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `显示 ${visible} / ${total}`;
	return `${visible} of ${total} shown`;
}

export function formatRowNumber(row: number, override?: string | null): string {
	return detectLocale(override) === 'zh' ? `第 ${row} 行` : `Row ${row}`;
}

export function formatDeleteRowsTitle(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return count > 1 ? `删除 ${count} 行` : '删除此行';
	return count > 1 ? `Delete ${count} rows` : 'Delete row';
}

export function formatDeleteRowsMessage(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') {
		return count > 1
			? `将删除选中的 ${count} 行数据，可通过 Cmd/Ctrl+Z 撤销。`
			: '将删除当前行数据，可通过 Cmd/Ctrl+Z 撤销。';
	}
	return count > 1
		? `${count} rows will be removed. Cmd/Ctrl+Z undoes it.`
		: 'The row will be removed. Cmd/Ctrl+Z undoes it.';
}

export function formatDeleteColumnMessage(label: string, totalRows: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') {
		return `将删除“${label}”列以及全部 ${totalRows} 行中该列的值，可通过 Cmd/Ctrl+Z 撤销。`;
	}
	return `“${label}” and its value in every one of the ${totalRows} rows will be removed. Cmd/Ctrl+Z undoes it.`;
}

export function formatWriteSortMessage(
	total: number,
	description: string,
	hidden: number,
	override?: string | null,
): string {
	if (detectLocale(override) === 'zh') {
		const hiddenPart = hidden > 0 ? `当前被筛选隐藏的 ${hidden} 行也会一起重排，不会被删除。` : '';
		return `将按「${description}」的顺序重排全部 ${total} 行并写入原 CSV 文件。${hiddenPart}可通过 Cmd/Ctrl+Z 撤销。`;
	}
	const hiddenPart =
		hidden > 0 ? `The ${hidden} rows the filter is hiding are sorted too, not removed. ` : '';
	return `${total} rows will be written in this order: ${description}. ${hiddenPart}This is a change to the file, and it is the only thing sorting ever writes. Cmd/Ctrl+Z undoes it.`;
}

export function formatRowsWrittenNotice(description: string, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已按「${description}」顺序写入文件。`;
	return `Rows written in ${description} order.`;
}

export function formatShowMore(shown: number, total: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `加载更多（已显示 ${shown} / ${total} 条）`;
	return `Show more (${shown} of ${total} shown)`;
}

export function formatEmbedMoreRows(remaining: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `还有 ${remaining} 行未展示，点击右上角打开完整表格`;
	return `+${remaining} more ${remaining === 1 ? 'row' : 'rows'} — open in CSV Deck to view all`;
}

export function formatFindMatches(matches: number, cells: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `找到 ${matches} 处匹配（共 ${cells} 个单元格）`;
	return `${matches} ${matches === 1 ? 'match' : 'matches'} across ${cells} ${cells === 1 ? 'cell' : 'cells'}`;
}

export function formatReplacedNotice(matches: number, cells: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已替换 ${matches} 处（共修改 ${cells} 个单元格），可 Cmd/Ctrl+Z 撤销。`;
	return `Replaced ${matches} ${matches === 1 ? 'match' : 'matches'} in ${cells} ${cells === 1 ? 'cell' : 'cells'}.`;
}

export function formatExportedCsvNotice(rowCount: number, path: string, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已导出 ${rowCount} 行到 ${path}`;
	return `Exported ${rowCount} ${rowCount === 1 ? 'row' : 'rows'} to ${path}.`;
}

export function formatTableToCsvNotice(rowCount: number, path: string, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已将 ${rowCount} 行写入 ${path}（原笔记未修改）。`;
	return `${rowCount} rows written to ${path}. The note is unchanged.`;
}

export function formatOpenUrlTip(target: string, override?: string | null): string {
	return detectLocale(override) === 'zh' ? `打开链接 ${target}` : `Open ${target}`;
}

export function formatOpenNoteTip(target: string, override?: string | null): string {
	return detectLocale(override) === 'zh' ? `打开笔记“${target}”` : `Open note “${target}”`;
}

export function formatSettingWidthDesc(min: number, max: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') {
		return `未手动调整列宽时的默认像素宽度（${min}–${max}）。拖拽表头右边缘可调宽，双击右边缘可自适应列宽。`;
	}
	return `In pixels, for columns you have not resized. Drag a column’s right edge to change one, double-click that edge to auto-fit it. ${min}–${max}.`;
}

export function formatSettingDefaultsNote(
	rowNumbersOn: boolean,
	defaultWidth: number,
	override?: string | null,
): string {
	if (detectLocale(override) === 'zh') {
		return `默认值：行号${rowNumbersOn ? '开启' : '关闭'}，默认列宽 ${defaultWidth}px。排序与筛选仅影响视图展示，不会自动改动原 CSV 文件。`;
	}
	return `Defaults: row numbers ${rowNumbersOn ? 'on' : 'off'}, column width ${defaultWidth}px. Sorting a table never writes to it, whatever these are set to.`;
}

export function columnTypeLabel(type: string, override?: string | null): string {
	switch (type) {
		case 'auto':
			return t('typeAuto', override);
		case 'text':
			return t('typeText', override);
		case 'number':
			return t('typeNumber', override);
		case 'date':
			return t('typeDate', override);
		case 'boolean':
			return t('typeBoolean', override);
		default:
			return type;
	}
}

export function summaryMenuLabel(kind: string, override?: string | null): string {
	switch (kind) {
		case 'none':
			return t('summaryNone', override);
		case 'count':
			return t('summaryCount', override);
		case 'filled':
			return t('summaryFilled', override);
		case 'empty':
			return t('summaryEmpty', override);
		case 'unique':
			return t('summaryUnique', override);
		case 'percentFilled':
			return t('summaryPercentFilled', override);
		case 'percentEmpty':
			return t('summaryPercentEmpty', override);
		case 'sum':
			return t('summarySum', override);
		case 'average':
			return t('summaryAverage', override);
		case 'median':
			return t('summaryMedian', override);
		case 'min':
			return t('summaryMin', override);
		case 'max':
			return t('summaryMax', override);
		case 'range':
			return t('summaryRange', override);
		default:
			return kind;
	}
}

export function formatDedupeSummary(duplicateCount: number, override?: string | null): string {
	if (duplicateCount === 0) return t('dedupeNoDupes', override);
	if (detectLocale(override) === 'zh') return `发现 ${duplicateCount} 条重复行（删除后支持 Cmd/Ctrl+Z 撤销）。`;
	return duplicateCount === 1
		? 'Found 1 duplicate row (undoable with Cmd/Ctrl+Z).'
		: `Found ${duplicateCount} duplicate rows (undoable with Cmd/Ctrl+Z).`;
}

export function formatDedupeNotice(removed: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已删除 ${removed} 条重复行。`;
	return removed === 1 ? 'Removed 1 duplicate row.' : `Removed ${removed} duplicate rows.`;
}

export function formatTrimNotice(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已清理 ${count} 个单元格的首尾空格。`;
	return count === 1 ? 'Trimmed whitespace in 1 cell.' : `Trimmed whitespace in ${count} cells.`;
}

export function formatBulkEditNotice(rowCount: number, columnName: string, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已批量更新 ${rowCount} 行的「${columnName}」。`;
	return `Updated “${columnName}” across ${rowCount} row${rowCount === 1 ? '' : 's'}.`;
}

export function formatCreatedNoteNotice(fileName: string, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已创建笔记 ${fileName}。`;
	return `Created note ${fileName}.`;
}

export function summaryShortLabel(kind: string, override?: string | null): string {
	switch (kind) {
		case 'count':
			return t('summaryShortCount', override);
		case 'filled':
			return t('summaryShortFilled', override);
		case 'empty':
			return t('summaryShortEmpty', override);
		case 'unique':
			return t('summaryShortUnique', override);
		case 'percentFilled':
			return t('summaryShortPercentFilled', override);
		case 'percentEmpty':
			return t('summaryShortPercentEmpty', override);
		case 'sum':
			return t('summaryShortSum', override);
		case 'average':
			return t('summaryShortAverage', override);
		case 'median':
			return t('summaryShortMedian', override);
		case 'min':
			return t('summaryShortMin', override);
		case 'max':
			return t('summaryShortMax', override);
		case 'range':
			return t('summaryShortRange', override);
		default:
			return '';
	}
}

/** The name a column goes by: its header, or its position when the header is blank. */
export function columnLabel(column: { name: string; index: number }, override?: string | null): string {
	if (column.name) return column.name;
	return detectLocale(override) === 'zh' ? `第 ${column.index + 1} 列` : `Column ${column.index + 1}`;
}

/** The tooltip on a link in a cell, where a plain click selects and only a modified one opens. */
export function linkHint(isMac: boolean, override?: string | null): string {
	const key = isMac ? 'Cmd' : 'Ctrl';
	return detectLocale(override) === 'zh' ? `按住 ${key} 点击打开` : `${key}-click to open`;
}

/** Where in the file a parse warning is about. Both numbers are zero-based. */
export function formatWarningWhere(row: number, field: number | null, override?: string | null): string {
	if (detectLocale(override) === 'zh') {
		return field === null ? `第 ${row + 1} 行` : `第 ${row + 1} 行第 ${field + 1} 个字段`;
	}
	return field === null ? `Row ${row + 1}` : `Row ${row + 1}, field ${field + 1}`;
}

export function formatPasteClippedNotice(cutRows: number, cutColumns: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') {
		const left: string[] = [];
		if (cutRows > 0) left.push(`${cutRows} 行`);
		if (cutColumns > 0) left.push(`${cutColumns} 列`);
		return `已粘贴到表格边缘，超出的 ${left.join('和 ')}未粘贴。`;
	}
	const left: string[] = [];
	if (cutRows > 0) left.push(cutRows === 1 ? '1 row' : `${cutRows} rows`);
	if (cutColumns > 0) left.push(cutColumns === 1 ? '1 column' : `${cutColumns} columns`);
	return `Pasted up to the edge of the table: ${left.join(' and ')} left out.`;
}

export function formatPasteSkippedNotice(skipped: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `已跳过计算列上的 ${skipped} 个单元格。`;
	return `Skipped ${skipped === 1 ? '1 cell' : `${skipped} cells`} on computed columns.`;
}

export function formatCreateFailedNotice(reason: string, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `创建文件失败：${reason}`;
	return `Could not create the file: ${reason}`;
}

function pick(en: string, zh: string): string {
	return detectLocale() === 'zh' ? zh : en;
}

/**
 * What a formula says when it cannot be read, or cannot be worked out for a
 * row. Kept here rather than beside the parser so that the wording has one
 * home in both languages.
 */
export const formulaText = {
	unclosedBracket: () => pick('A column reference is missing its closing “]”.', '列引用缺少结尾的“]”。'),
	unknownCharacter: (char: string) => pick(`I do not know what to do with “${char}”.`, `无法识别“${char}”。`),
	unclosedQuote: () => pick('A piece of text is missing its closing quote.', '文本缺少结尾的引号。'),
	leftover: (rest: string) =>
		pick(`There is something left over after the end of the formula: “${rest}”.`, `公式末尾有多余的内容：“${rest}”。`),
	stopsEarly: () => pick('The formula stops before it says anything.', '公式在这里中断了，后面缺少内容。'),
	emptyReference: () => pick('An empty “[]” names no column.', '空的“[]”没有指定任何列。'),
	notAFunction: (name: string) =>
		pick(
			`“${name}” is not a function. A column goes in brackets: [${name}].`,
			`“${name}”不是函数。引用列请加方括号：[${name}]。`,
		),
	unclosedParen: () => pick('A “(” is never closed.', '有一个“(”没有闭合。'),
	cannotStartValue: (token: string) => pick(`“${token}” cannot start a value.`, `“${token}”不能作为值的开头。`),
	argumentSeparator: () =>
		pick(
			'A function’s arguments need a “,” between them, and a “)” at the end.',
			'函数的参数之间要用“,”分隔，并以“)”结尾。',
		),
	empty: () => pick('A derived column needs a formula.', '计算列需要填写公式。'),
	divideByZero: () => pick('Dividing by zero.', '除数为零。'),
	remainderByZero: () => pick('Taking a remainder by zero.', '取余的除数为零。'),
	notANumber: (value: string) => pick(`“${value}” is not a number.`, `“${value}”不是数字。`),
	needsDate: (name: string, value: string) =>
		pick(`${name} needs a date, and “${value}” is not one.`, `${name} 需要日期，而“${value}”不是日期。`),
	unknownFunction: (name: string) => pick(`There is no function called “${name}”.`, `没有名为“${name}”的函数。`),
	wrongArgumentCount: (signature: string, count: number) =>
		pick(
			`${signature} does not take ${count} argument${count === 1 ? '' : 's'}.`,
			`${signature} 不接受 ${count} 个参数。`,
		),
	ifNeedsTest: () =>
		pick('if(test, then, else) needs a test and a value.', 'if(test, then, else) 需要一个条件和一个值。'),
	unknownColumn: (name: string) => pick(`There is no column called “${name}”.`, `没有名为“${name}”的列。`),
	dependencyFailed: (name: string) => pick(`“${name}” could not be worked out.`, `“${name}”无法计算。`),
	selfReference: (name: string) => pick(`“${name}” is computed from itself.`, `“${name}”引用了自身。`),
	unreadable: () => pick('That formula cannot be read.', '无法解析该公式。'),
	failed: () => pick('That formula could not be worked out.', '该公式无法计算。'),
};

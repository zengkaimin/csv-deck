/**
 * Lightweight automatic English / Chinese localisation.
 *
 * Reads Obsidian's language preference (`localStorage['language']`, falling
 * back to `<html lang>` and `navigator.language`) with zero settings or extra
 * storage. English stays the default for every other locale.
 */

export type Locale = 'en' | 'zh';

const MESSAGES = {
	// View switcher & toolbar
	tableView: { en: 'Table view', zh: '表格视图' },
	galleryView: { en: 'Gallery view', zh: '画廊视图' },
	boardView: { en: 'Board view', zh: '看板视图' },
	searchPlaceholder: { en: 'Search all columns…', zh: '搜索所有列…' },
	search: { en: 'Search', zh: '搜索' },
	closeSearch: { en: 'Close search', zh: '关闭搜索' },
	viewTools: { en: 'View tools', zh: '视图工具' },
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
} as const;

export type MessageKey = keyof typeof MESSAGES;

export function detectLocale(override?: string | null): Locale {
	if (override !== undefined && override !== null) {
		return override.toLowerCase().startsWith('zh') ? 'zh' : 'en';
	}
	const docLang = typeof document !== 'undefined' ? document.documentElement?.lang : '';
	const navLang = typeof navigator !== 'undefined' ? navigator.language : '';
	const raw = safeLocalStorageLang() || docLang || navLang || 'en';
	return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export function t(key: MessageKey, override?: string | null): string {
	return MESSAGES[key][detectLocale(override)];
}

export function formatMatchCount(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `${count} 条匹配`;
	return count === 1 ? '1 match' : `${count} matches`;
}

export function formatRowCount(count: number, override?: string | null): string {
	if (detectLocale(override) === 'zh') return `${count} 行`;
	return count === 1 ? '1 row' : `${count} rows`;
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

function safeLocalStorageLang(): string | null {
	try {
		if (typeof localStorage !== 'undefined') return localStorage.getItem('language');
	} catch {
		return null;
	}
	return null;
}

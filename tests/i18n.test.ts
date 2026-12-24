import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
	detectLocale,
	formatCsvFileCount,
	formatEmptyFieldsToggle,
	formatFieldsShown,
	formatFilterCount,
	formatHiddenCount,
	formatMatchCount,
	formatMoreFields,
	formatRowCount,
	formatRowNumber,
	columnLabel,
	formatPasteClippedNotice,
	formatPasteSkippedNotice,
	formatSortCount,
	formatWarningWhere,
	formulaText,
	linkHint,
	setAppLanguage,
	t,
} from '../src/i18n.ts';
import { parseFormula } from '../src/table/formula.ts';

describe('i18n', () => {
	test('detects Chinese variants and defaults all other locales to English', () => {
		assert.equal(detectLocale('zh'), 'zh');
		assert.equal(detectLocale('zh-CN'), 'zh');
		assert.equal(detectLocale('zh-TW'), 'zh');
		assert.equal(detectLocale('ZH_HK'), 'zh');
		assert.equal(detectLocale('en'), 'en');
		assert.equal(detectLocale('en-US'), 'en');
		assert.equal(detectLocale('ja'), 'en');
		assert.equal(detectLocale(''), 'en');
	});

	test('translates UI strings in both English and Chinese', () => {
		assert.equal(t('boardView', 'en'), 'Board view');
		assert.equal(t('boardView', 'zh-CN'), '看板视图');
		assert.equal(t('filterTitle', 'en'), 'Filters');
		assert.equal(t('filterTitle', 'zh'), '筛选条件');
		assert.equal(t('newRowTitle', 'en'), 'New row');
		assert.equal(t('newRowTitle', 'zh'), '新增记录');
		assert.equal(t('browseCsvData', 'en'), 'Browse CSV data');
		assert.equal(t('browseCsvData', 'zh'), '浏览 CSV 数据');
	});

	test('formats dynamic counts with proper English plurals and Chinese labels', () => {
		assert.equal(formatMatchCount(1, 'en'), '1 match');
		assert.equal(formatMatchCount(3, 'en'), '3 matches');
		assert.equal(formatMatchCount(3, 'zh'), '3 条匹配');

		assert.equal(formatRowCount(1, 'en'), '1 row');
		assert.equal(formatRowCount(5, 'en'), '5 rows');
		assert.equal(formatRowCount(5, 'zh'), '5 行');

		assert.equal(formatHiddenCount(2, 'en'), '2 hidden');
		assert.equal(formatHiddenCount(2, 'zh'), '已隐藏 2 列');

		assert.equal(formatFilterCount(1, 'en'), '1 filter');
		assert.equal(formatFilterCount(2, 'en'), '2 filters');
		assert.equal(formatFilterCount(2, 'zh'), '2 项筛选');

		assert.equal(formatSortCount(1, 'en'), '1 sort');
		assert.equal(formatSortCount(2, 'en'), '2 sorts');
		assert.equal(formatSortCount(2, 'zh'), '2 项排序');

		assert.equal(formatEmptyFieldsToggle(1, 'en'), 'Show 1 empty field');
		assert.equal(formatEmptyFieldsToggle(4, 'en'), 'Show 4 empty fields');
		assert.equal(formatEmptyFieldsToggle(0, 'en'), 'Hide empty fields');
		assert.equal(formatEmptyFieldsToggle(4, 'zh'), '展开 4 个空字段');
		assert.equal(formatEmptyFieldsToggle(0, 'zh'), '收起空字段');

		assert.equal(formatMoreFields(1, 'en'), '+1 more field');
		assert.equal(formatMoreFields(3, 'zh'), '还有 3 个字段');

		assert.equal(formatFieldsShown(4, 10, 'en'), '4 of 10 shown');
		assert.equal(formatFieldsShown(4, 10, 'zh'), '显示 4 / 10');

		assert.equal(formatRowNumber(7, 'en'), 'Row 7');
		assert.equal(formatRowNumber(7, 'zh'), '第 7 行');
	});
	test('reports the CSV picker result count and native display limit in both languages', () => {
		assert.equal(formatCsvFileCount(0, 100, 'zh'), '0 个 CSV 文件');
		assert.equal(formatCsvFileCount(1, 100, 'en'), '1 CSV file');
		assert.equal(formatCsvFileCount(100, 100, 'en'), '100 CSV files');
		assert.equal(formatCsvFileCount(108, 100, 'en'), 'Showing 100 of 108 CSV files');
		assert.equal(formatCsvFileCount(108, 100, 'zh'), '显示 100 / 108 个 CSV 文件');
	});
	test('names a column by its header, or by its position when the header is blank', () => {
		assert.equal(columnLabel({ name: 'Price', index: 2 }, 'zh'), 'Price');
		assert.equal(columnLabel({ name: '', index: 2 }, 'en'), 'Column 3');
		assert.equal(columnLabel({ name: '', index: 2 }, 'zh'), '第 3 列');
	});

	test('says what a paste left out in both languages', () => {
		assert.equal(formatPasteClippedNotice(1, 0, 'en'), 'Pasted up to the edge of the table: 1 row left out.');
		assert.equal(
			formatPasteClippedNotice(2, 3, 'en'),
			'Pasted up to the edge of the table: 2 rows and 3 columns left out.',
		);
		assert.equal(formatPasteClippedNotice(2, 3, 'zh'), '已粘贴到表格边缘，超出的 2 行和 3 列未粘贴。');
		assert.equal(formatPasteSkippedNotice(1, 'en'), 'Skipped 1 cell on computed columns.');
		assert.equal(formatPasteSkippedNotice(4, 'zh'), '已跳过计算列上的 4 个单元格。');
	});

	test('locates a parse warning and words the link hint per platform', () => {
		assert.equal(formatWarningWhere(0, null, 'en'), 'Row 1');
		assert.equal(formatWarningWhere(0, 1, 'en'), 'Row 1, field 2');
		assert.equal(formatWarningWhere(0, 1, 'zh'), '第 1 行第 2 个字段');
		assert.equal(linkHint(true, 'en'), 'Cmd-click to open');
		assert.equal(linkHint(false, 'zh'), '按住 Ctrl 点击打开');
	});

	test('words formula errors in the app language', () => {
		try {
			setAppLanguage('zh');
			assert.equal(formulaText.divideByZero(), '除数为零。');
			assert.equal(formulaText.unknownColumn('price'), '没有名为“price”的列。');
			assert.throws(() => parseFormula('frobnicate(1)'), /没有名为“frobnicate”的函数/);
			setAppLanguage('en');
			assert.equal(formulaText.divideByZero(), 'Dividing by zero.');
			assert.equal(formulaText.wrongArgumentCount('year(date)', 1), 'year(date) does not take 1 argument.');
			assert.throws(() => parseFormula('frobnicate(1)'), /no function called “frobnicate”/);
		} finally {
			setAppLanguage(null);
		}
	});
});

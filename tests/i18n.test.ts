import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
	detectLocale,
	formatEmptyFieldsToggle,
	formatFieldsShown,
	formatFilterCount,
	formatHiddenCount,
	formatMatchCount,
	formatMoreFields,
	formatRowCount,
	formatRowNumber,
	formatSortCount,
	t,
} from '../src/i18n.ts';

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
});

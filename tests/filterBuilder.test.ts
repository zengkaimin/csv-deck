import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { compileFilter } from '../src/table/filter.ts';
import {
	FILTER_OPERATORS,
	composeFilterExpression,
	operatorNeedsValue,
	parseSimpleFilter,
} from '../src/table/filterBuilderModel.ts';

describe('filterBuilderModel', () => {
	test('operatorNeedsValue is false only for emptiness checks', () => {
		for (const op of FILTER_OPERATORS) {
			assert.equal(operatorNeedsValue(op), op !== 'is_empty' && op !== 'is_not_empty');
		}
	});

	test('composes and round-trips every single-clause operator with compileFilter', () => {
		const cases = [
			{ op: 'contains', value: 'alpha', expr: 'alpha', match: 'Alpha Beta', miss: 'Gamma' },
			{ op: 'not_contains', value: 'alpha', expr: '!alpha', match: 'Gamma', miss: 'Alpha Beta' },
			{ op: 'equals', value: 'Done', expr: '= Done', match: 'done', miss: 'Done today' },
			{ op: 'not_equals', value: 'Done', expr: '!= Done', match: 'Pending', miss: 'Done' },
			{ op: 'gt', value: '80', expr: '> 80', match: '95', miss: '80' },
			{ op: 'gte', value: '80', expr: '>= 80', match: '80', miss: '79' },
			{ op: 'lt', value: '10', expr: '< 10', match: '5', miss: '10' },
			{ op: 'lte', value: '10', expr: '<= 10', match: '10', miss: '11' },
			{ op: 'is_empty', value: '', expr: 'is empty', match: '   ', miss: 'x' },
			{ op: 'is_not_empty', value: '', expr: 'is not empty', match: 'x', miss: '' },
		] as const;

		for (const item of cases) {
			const expr = composeFilterExpression(item.op, item.value);
			assert.equal(expr, item.expr);
			assert.deepEqual(parseSimpleFilter(expr), { operator: item.op, value: item.value });

			const compiled = compileFilter(expr);
			assert.equal(compiled.problem, null);
			assert.ok(compiled.test);
			assert.equal(compiled.test(item.match), true, `${item.op} should match ${item.match}`);
			assert.equal(compiled.test(item.miss), false, `${item.op} should not match ${item.miss}`);
		}
	});

	test('quotes values containing spaces or connectives and round-trips them cleanly', () => {
		const expr = composeFilterExpression('equals', 'In progress');
		assert.equal(expr, '= "In progress"');
		assert.deepEqual(parseSimpleFilter(expr), { operator: 'equals', value: 'In progress' });

		const compiled = compileFilter(expr);
		assert.equal(compiled.problem, null);
		assert.equal(compiled.test?.('In progress'), true);
		assert.equal(compiled.test?.('Done'), false);

		const withAnd = composeFilterExpression('not_equals', 'black and white');
		assert.equal(withAnd, '!= "black and white"');
		assert.deepEqual(parseSimpleFilter(withAnd), { operator: 'not_equals', value: 'black and white' });
	});

	test('returns empty string for unfinished value-bearing clauses', () => {
		assert.equal(composeFilterExpression('contains', '   '), '');
		assert.equal(composeFilterExpression('gt', ''), '');
		assert.equal(composeFilterExpression('is_empty', ''), 'is empty');
	});

	test('leaves complex expressions (and/or/comma/regex/range) in raw mode', () => {
		assert.equal(parseSimpleFilter('> 10 and < 20'), null);
		assert.equal(parseSimpleFilter('= Done or = Active'), null);
		assert.equal(parseSimpleFilter('= Done, = Active'), null);
		assert.equal(parseSimpleFilter('10..20'), null);
		assert.equal(parseSimpleFilter('/^foo.*bar$/'), null);
	});
});

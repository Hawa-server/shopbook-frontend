// Tests for the expense rules (FE10): category names compared ignoring capitals and spaces, usual categories
// first then the ready-made ones the shop doesn't have yet, the days an expense can be for, the checks before
// confirming, who can be reversed, and a day's totals (a reversal subtracts on its own day).
import { describe, expect, it } from 'vitest';
import { categoryChoices, canReverseExpense, dayChoices, dayExpenses, expenseProblems, findCategoryByName, nameKey, tidyName } from './expenseRules.js';

const now = Date.parse('2026-11-30T12:00:00.000Z');
const starterName = (key) => ({ market_levy: 'Market levy', transport: 'Transport', porters: 'Porters', food: 'Food', bags_packaging: 'Bags and packaging', phone_data: 'Phone and data', rent: 'Rent' })[key];
const exp = (id, extra = {}) => ({ id, categoryId: null, amountMinor: 1000, method: 'cash', businessDate: '2026-11-30', recordedAt: '2026-11-30T09:00:00.000Z', correctsExpenseId: null, ...extra });

describe('category names', () => {
  it('tidies names and compares them ignoring capitals and spaces', () => {
    expect(tidyName('  Market   levy ')).toBe('Market levy');
    expect(nameKey('Market Levy')).toBe(nameKey('marketlevy'));
    expect(findCategoryByName([{ id: 'c1', name: 'MARKET  levy', isActive: false }], 'Market levy')?.id).toBe('c1');
  });
});

describe('what is offered', () => {
  it('the usual categories first (most used in 30 days), then the ready-made ones the shop does not have yet', () => {
    const categories = [{ id: 'a', name: 'Porters', isActive: true }, { id: 'b', name: 'Water', isActive: true }, { id: 'h', name: 'Old', isActive: false }];
    const expenses = [exp('1', { categoryId: 'b' }), exp('2', { categoryId: 'b' }), exp('3', { categoryId: 'a' }), exp('4', { categoryId: 'a', recordedAt: '2026-10-01T09:00:00.000Z' })];
    const choices = categoryChoices(categories, expenses, starterName, now);
    expect(choices.map((c) => c.category?.name ?? c.name)).toEqual(['Water', 'Porters', 'Market levy', 'Transport', 'Food', 'Bags and packaging', 'Phone and data', 'Rent']);
  });
  it('a hidden category with a ready-made name is not offered again as ready-made', () => {
    const choices = categoryChoices([{ id: 'r', name: 'rent', isActive: false }], [], starterName, now);
    expect(choices.some((c) => c.name === 'Rent' || c.category?.name === 'rent')).toBe(false);
  });
  it('offers today and up to 7 days back, newest first', () => {
    expect(dayChoices('2026-12-02')).toEqual(['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-29', '2026-11-28', '2026-11-27', '2026-11-26', '2026-11-25']);
  });
});

describe('checks before confirming', () => {
  const base = { amount: { ok: true, minor: 2000 }, hasCategory: true, description: '', method: 'cash', methods: ['cash', 'mobile_money'] };
  it('a category or a description is needed', () => {
    expect(expenseProblems(base)).toEqual({});
    expect(expenseProblems({ ...base, hasCategory: false })).toEqual({ category: 'expense.error.categoryOrDescription' });
    expect(expenseProblems({ ...base, hasCategory: false, description: ' Two porters ' })).toEqual({});
  });
  it('the amount must be at least 1 and at most 1,000,000; a switched-off method is refused', () => {
    expect(expenseProblems({ ...base, amount: { ok: true, minor: 0 } }).amount).toBe('expense.error.amount');
    expect(expenseProblems({ ...base, amount: { ok: true, minor: 100_000_001 } }).amount).toBe('expense.error.tooMuch');
    expect(expenseProblems({ ...base, amount: { ok: false, error: 'money.error.empty' } }).amount).toBe('money.error.empty');
    expect(expenseProblems({ ...base, method: 'mobile_money', methods: ['cash'] }).method).toBe('expense.error.method');
  });
});

describe('reversing', () => {
  it('once only, never a reversal, never while one waits to be sent, never a refused one', () => {
    const original = exp('e1');
    const reversal = exp('r1', { correctsExpenseId: 'e1' });
    expect(canReverseExpense(original, [original], [])).toBe(true);
    expect(canReverseExpense(original, [original, reversal], [])).toBe(false);
    expect(canReverseExpense(reversal, [original, reversal], [])).toBe(false);
    expect(canReverseExpense(original, [original], [{ type: 'expense.create', payload: { correctsExpenseId: 'e1' } }])).toBe(false);
    expect(canReverseExpense(exp('x', { syncState: 'notAccepted' }), [], [])).toBe(false);
    expect(canReverseExpense(original, [original, { ...reversal, syncState: 'notAccepted' }], [])).toBe(true);
  });
});

describe("a day's expenses", () => {
  it('totals per method; a reversal subtracts on its own day and shows beside its original; refused ones do not count', () => {
    const list = [
      exp('e1', { amountMinor: 20000, recordedAt: '2026-11-30T08:00:00.000Z' }),
      exp('r1', { amountMinor: 20000, correctsExpenseId: 'e1', recordedAt: '2026-11-30T08:05:00.000Z' }),
      exp('e2', { amountMinor: 2000, recordedAt: '2026-11-30T08:06:00.000Z' }),
      exp('e3', { amountMinor: 500, method: 'mobile_money' }),
      exp('e4', { amountMinor: 900, syncState: 'notAccepted' }),
      exp('old', { amountMinor: 3000, businessDate: '2026-11-29' }),
      exp('r2', { amountMinor: 3000, correctsExpenseId: 'old', recordedAt: '2026-11-30T10:00:00.000Z' }),
    ];
    const day = dayExpenses(list, '2026-11-30');
    expect(day.byMethod).toEqual({ cash: 20000 - 20000 + 2000 - 3000, mobile_money: 500 });
    expect(day.totalMinor).toBe(-500);
    expect(day.entries.map((e) => [e.expense.id, e.reversal?.id ?? e.original?.id ?? null])).toEqual([['r2', 'old'], ['e3', null], ['e4', null], ['e2', null], ['e1', 'r1']]);
    expect(dayExpenses(list, '2026-11-29').byMethod).toEqual({ cash: 3000 });
  });
});

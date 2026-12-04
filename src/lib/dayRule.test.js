// Tests the app's day rule against the SHARED fixtures in docs/api.md (the same cases the server tests), read
// from the file itself, with every list of rows as given and reversed (the answers must not depend on order).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dayFigures } from './dayRule.js';

const apiMd = readFileSync(new URL('../../docs/api.md', import.meta.url), 'utf8');
const block = apiMd.split('<!-- day-rule-fixtures:start -->')[1]?.split('<!-- day-rule-fixtures:end -->')[0] ?? '';
const fixtures = JSON.parse(block.replace(/^[\s\S]*?```json/, '').replace(/```[\s\S]*$/, ''));
const LISTS = ['sales', 'corrections', 'repayments', 'expenses', 'openingDebts', 'debtWriteOffs'];
const reversed = (input) => ({ ...input, ...Object.fromEntries(LISTS.map((k) => [k, [...(input[k] ?? [])].reverse()])) });

describe('day rule: api.md shared fixtures', () => {
  it('finds the fixtures in api.md', () => expect(fixtures.cases.length).toBeGreaterThanOrEqual(4));
  for (const c of fixtures.cases) {
    it(`${c.name} (as given)`, () => expect(dayFigures(c.input)).toEqual(c.expect));
    it(`${c.name} (reversed)`, () => expect(dayFigures(reversed(c.input))).toEqual(c.expect));
  }
});

describe('day rule: the phone\'s own cases', () => {
  it('a day with nothing still lists the business\'s methods, expecting only the change started with', () => {
    const out = dayFigures({ date: '2026-12-01', timeZone: 'Africa/Accra', paymentMethods: ['cash', 'mobile_money'], startingCashMinor: 2000 });
    expect(out.methods.map((m) => [m.method, m.expectedMinor])).toEqual([['cash', 2000], ['mobile_money', 0]]);
    expect(out.byPerson).toEqual([]);
    expect(out.profit).toEqual({ salesProfitMinor: 0, correctionsMinor: 0, expensesMinor: 0, profitMinor: 0, incomplete: false });
  });
});

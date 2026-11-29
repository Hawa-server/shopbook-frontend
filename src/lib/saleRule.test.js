// Tests the app's sale rule against the SHARED fixtures in docs/api.md (the same cases the server tests),
// read from the file itself so they can never drift apart.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lineTotal, needsPriceNote, saleTotals, setPrice } from './saleRule.js';

const apiMd = readFileSync(new URL('../../docs/api.md', import.meta.url), 'utf8');
const block = apiMd.split('<!-- sale-rule-fixtures:start -->')[1]?.split('<!-- sale-rule-fixtures:end -->')[0] ?? '';
const fixtures = JSON.parse(block.replace(/^[\s\S]*?```json/, '').replace(/```[\s\S]*$/, ''));

describe('sale rule: api.md shared fixtures', () => {
  it('finds the fixtures in api.md', () => {
    expect(fixtures.lineTotal.length).toBeGreaterThanOrEqual(8);
    expect(fixtures.setPrice.length).toBeGreaterThanOrEqual(6);
  });
  for (const c of fixtures.lineTotal) {
    it(`line total: ${c.name}`, () => expect(lineTotal(c.quantityUnits, c.agreedPriceMinor, c.unitScale)).toEqual(c.expect));
  }
  for (const c of fixtures.setPrice) {
    it(`set price: ${c.name}`, () => expect(setPrice(c.priceType, c.product, c.size)).toBe(c.expect));
  }
});

describe('sale totals and notes', () => {
  it('adds the lines and the payments; credit is what is left, never below zero', () => {
    expect(saleTotals([22000, 3763], [20000, 5000])).toEqual({ subtotalMinor: 25763, paidMinor: 25000, creditMinor: 763 });
    expect(saleTotals([1000], [1000])).toEqual({ subtotalMinor: 1000, paidMinor: 1000, creditMinor: 0 });
  });
  it('needs a note only when the agreed price differs from the set price', () => {
    expect(needsPriceNote(11000, 12000)).toBe(true);
    expect(needsPriceNote(12000, 12000)).toBe(false);
  });
});

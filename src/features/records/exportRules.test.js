// Tests for Download my records (FE13 part A): the dates offered, the limits api.md sets, and the paths.
import { describe, expect, it } from 'vitest';
import { datesProblem, exportPath, firstDates } from './exportRules.js';

describe('download my records', () => {
  it('offers the 1st of this month to today', () => {
    expect(firstDates('2026-12-04')).toEqual({ from: '2026-12-01', to: '2026-12-04' });
  });
  it('checks the dates: both needed, in order, not in the future, at most 366 days counting both ends', () => {
    const today = '2026-12-04';
    expect(datesProblem({ from: '2026-12-01', to: today }, today)).toBeNull();
    expect(datesProblem({ from: '', to: today }, today)).toBe('records.error.dates');
    expect(datesProblem({ from: '2026-12-03', to: '2026-12-01' }, today)).toBe('records.error.order');
    expect(datesProblem({ from: '2026-12-01', to: '2026-12-05' }, today)).toBe('records.error.future');
    expect(datesProblem({ from: '2025-12-04', to: today }, today)).toBeNull(); // 366 days
    expect(datesProblem({ from: '2025-12-03', to: today }, today)).toBe('records.error.tooLong');
  });
  it('sends dates only for the files that need them', () => {
    const dates = { from: '2026-11-01', to: '2026-11-30' };
    expect(exportPath('products', dates)).toBe('/api/export/products.csv');
    expect(exportPath('sales', dates)).toBe('/api/export/sales.csv?from=2026-11-01&to=2026-11-30');
  });
});

import { csv, period } from './registers.policy';

it('covers inclusive calendar days in Kinshasa', () => {
  const range = period({ from: '2028-02-29', to: '2028-03-01' }, 30);
  expect(range.start.toISOString()).toBe('2028-02-28T23:00:00.000Z');
  expect(range.endExclusive.toISOString()).toBe('2028-03-01T23:00:00.000Z');
});
it('rejects invalid, reversed and unbounded dates', () => {
  expect(() => period({ from: '2026-02-29' }, 7)).toThrow();
  expect(() => period({ from: '2026-02-03', to: '2026-02-02' }, 7)).toThrow();
  expect(() => period({ from: '2024-01-01', to: '2026-01-01' }, 7)).toThrow();
});
it('quotes fields and neutralizes spreadsheet formulas in external references', () => {
  const data = csv([{ id: 'test', source: 'PAYMENT', reference: ' =1+"a";\n',
    occurredAt: new Date(0), status: 'PENDING', currency: 'USD', amount: '9007199254740993' }]);
  expect(data).toContain("' =1+");
  expect(data).toContain('""a"";');
  expect(data).toContain('9007199254740993');
  expect(data.split('\n')).toHaveLength(2);
});

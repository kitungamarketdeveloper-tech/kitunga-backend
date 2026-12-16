import { reportingWindow } from './dashboard.policy';

it('rolls over at midnight in Kinshasa, including the year boundary', () => {
  const period = reportingWindow(new Date('2026-12-31T23:00:00Z'), 3);
  expect(period.labels).toEqual(['2026-12-30','2026-12-31','2027-01-01']);
  expect(period.start.toISOString()).toBe('2026-12-29T23:00:00.000Z');
  expect(period.today.toISOString()).toBe('2026-12-31T23:00:00.000Z');
});

it('includes leap day and excludes tomorrow', () => {
  expect(reportingWindow(new Date('2028-02-29T22:59:59.999Z'), 2).labels)
    .toEqual(['2028-02-28','2028-02-29']);
});

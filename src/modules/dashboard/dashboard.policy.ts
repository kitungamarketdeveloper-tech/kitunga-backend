const day = 86400000;
const offset = 3600000; // Kinshasa, UTC+1 year-round
export const currencies = ['USD', 'CDF'] as const;

export function reportingWindow(now: Date, days: number) {
  const midnight = Math.floor((now.getTime() + offset) / day) * day;
  const labels = Array.from({ length: days }, (_, index) =>
    new Date(midnight - (days - 1 - index) * day).toISOString().slice(0, 10));
  const today = new Date(midnight - offset);
  const start = new Date(today.getTime() - (days - 1) * day);
  return { timezone: 'Africa/Kinshasa', labels, start, today, asOf: now };
}

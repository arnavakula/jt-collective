// ISO 8601 week number — Mon-based week containing the year's first Thursday.
export function getISOWeek(date: Date): { week: number; year: number } {
  const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return { week, year: tmp.getUTCFullYear() };
}

export function generateBatchCode(date: Date = new Date()): string {
  const { week, year } = getISOWeek(date);
  return `FL-W${week}-${year}`;
}

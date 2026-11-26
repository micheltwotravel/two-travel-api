const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const isIsoDate = (s: string) => ISO.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const ms = (s: string) => Date.parse(s + 'T00:00:00Z');
export const nightsBetween = (checkIn: string, checkOut: string) => Math.round((ms(checkOut) - ms(checkIn)) / 86_400_000);
export const addDays = (s: string, n: number) => new Date(ms(s) + n * 86_400_000).toISOString().slice(0, 10);
export const eachNight = (checkIn: string, checkOut: string): string[] => {
  const out: string[] = [];
  for (let d = checkIn; d < checkOut; d = addDays(d, 1)) out.push(d);
  return out;
};
export const daysUntil = (from: Date, date: string) => Math.floor((ms(date) - Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate())) / 86_400_000);
export const today = () => new Date().toISOString().slice(0, 10);

// 日期工具：统一 YYYY-MM-DD 格式和简单日期运算。

const DAY_MS = 24 * 60 * 60 * 1000;

export function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function toDate(value: string | number | Date): Date {
  // 始终克隆一份，避免修改调用方持有的 Date 对象。
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function dateKey(value: string | number | Date): string {
  const date = toDate(value);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function addDays(base: string | number | Date, days: number): Date {
  const date = toDate(base);
  date.setDate(date.getDate() + Number(days || 0));
  return date;
}

export function diffDays(start: string | number | Date, end: string | number | Date): number {
  return Math.round((toDate(end).getTime() - toDate(start).getTime()) / DAY_MS);
}

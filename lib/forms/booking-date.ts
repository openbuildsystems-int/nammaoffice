import { isValidDate } from "./validators";

/** The picker describes time at our Indian centres, regardless of the server's timezone. */
export function parseBookingDateTime(value: string): Date | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/.exec(value);
  if (!match || !isValidDate(match[1]) || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4] || 0) > 59) return null;
  const offset = match[6];
  if (offset && offset !== "Z" && (Number(offset.slice(1, 3)) > 23 || Number(offset.slice(4)) > 59)) return null;
  const date = new Date(offset ? value : `${value}+05:30`);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function formatBookingDateTime(date: Date): string {
  const datePart = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" }).format(date).replace(/ /g, "-");
  const timePart = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true }).format(date).toUpperCase().replace(/\s+/g, " ");
  return `${datePart} ${timePart}`;
}

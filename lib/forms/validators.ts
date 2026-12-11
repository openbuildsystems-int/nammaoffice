/**
 * Shared form-validation helpers so every form validates phone/email the
 * same way (avoids per-form drift). Phone accepts Indian + international
 * formats by counting digits; email uses the same permissive pattern the
 * API routes already use, trimmed so " a@b.com " isn't falsely rejected.
 */
export const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isValidEmail = (v: string) => v.trim().length <= 254 && EMAIL_RX.test(v.trim());

/** Strip everything that isn't a digit (drops +, spaces, dashes, parens). */
export const phoneDigits = (v: string) => v.replace(/\D/g, "");

/** A usable phone has 10–13 digits (10-digit local up to +91 / longer intl). */
export const isValidPhone = (v: string, maxDigits = 13) => {
  const d = phoneDigits(v);
  return /^\+?[\d\s()-]+$/.test(v.trim()) && d.length >= 10 && d.length <= maxDigits;
};

/** Reject rolled-over calendar dates such as 31 February. */
export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function dateRangeError(start: string, end: string): string | null {
  if (!isValidDate(start) || !isValidDate(end)) return "Choose a valid start date and end date.";
  return end < start ? "End date must be on or after the start date." : null;
}

/** The picker is only a convenience; enforce these again on the server. */
export function attachmentSelectionError(file: Pick<File, "name" | "size" | "type">, accept: string, maxSizeMB: number): string | null {
  if (file.size === 0) return "This file is empty. Please choose another file.";
  if (file.size > maxSizeMB * 1024 * 1024) return `Choose a file that is ${maxSizeMB} MB or smaller.`;
  const name = file.name.toLowerCase();
  const allowed = accept.split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.some(value => value.startsWith(".") ? name.endsWith(value) : value.endsWith("/*") ? file.type.startsWith(value.slice(0, -1)) : file.type === value)) return "Choose one of the file types listed below the upload button.";
  if (!["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(file.type)) return "Choose a PDF, PNG, JPEG or WebP file.";
  return null;
}

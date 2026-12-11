import { isValidEmail, isValidPhone } from "@/lib/forms/validators";
import { createHash } from "node:crypto";
import { query } from "@/lib/studio/db";
import { trustedOrigins } from "@/lib/studio/config";

export class FormError extends Error { constructor(message: string, public status = 400) { super(message); } }
export function formError(error: unknown) {
  const status = error instanceof FormError ? error.status : 500;
  return Response.json({ error: error instanceof FormError ? error.message : "We could not complete your request. Please try again." }, { status, headers: status === 429 ? { "Retry-After": "900" } : {} });
}
async function boundedBody(request: Request, limit: number) {
  const origin = request.headers.get("origin");
  if (origin && !trustedOrigins().includes(origin)) throw new FormError("This request origin is not allowed.", 403);
  // Only trust this header when a configured reverse proxy replaces it.
  const ip = process.env.PUBLIC_FORMS_TRUST_PROXY === "true" ? request.headers.get("x-real-ip") || "unknown" : "unknown";
  const key = `public-form:${createHash("sha256").update(ip).digest("hex")}`;
  const [row] = await query<{ count: number }>(`INSERT INTO studio_limits(key,count,reset_at) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN studio_limits.reset_at<now() THEN 1 ELSE studio_limits.count+1 END,reset_at=CASE WHEN studio_limits.reset_at<now() THEN EXCLUDED.reset_at ELSE studio_limits.reset_at END RETURNING count`, [key]);
  if (row.count > (ip === "unknown" ? 300 : 30)) throw new FormError("Too many submissions. Please wait 15 minutes before trying again.", 429);
  if (Number(request.headers.get("content-length")) > limit) throw new FormError("The submission is too large.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new FormError("A request body is required.");
  const chunks: Uint8Array[] = []; let size = 0;
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; void reader.cancel(); }, 15000);
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new FormError("The submission is too large.", 413); }
      chunks.push(value);
    }
  } finally { clearTimeout(timer); reader.releaseLock(); }
  if (timedOut) throw new FormError("The upload timed out. Please try again.", 408);
  return Buffer.concat(chunks);
}
export async function readPublicJson(request: Request): Promise<Record<string, unknown>> {
  const bytes = await boundedBody(request, 64 * 1024);
  let value;
  try { value = JSON.parse(bytes.toString("utf8")); } catch { throw new FormError("Invalid JSON submission."); }
  if (!value || Array.isArray(value) || typeof value !== "object") throw new FormError("Invalid submission.");
  if (Object.keys(value).length > 60 || Object.values(value).some(v => !["string", "boolean", "number"].includes(typeof v) || (typeof v === "string" && v.length > 10000))) throw new FormError("Invalid field value.");
  return value;
}
export async function readPublicForm(request: Request): Promise<FormData> {
  const bytes = await boundedBody(request, 16 * 1024 * 1024);
  let data: FormData;
  try { data = await new Response(bytes, { headers: { "Content-Type": request.headers.get("content-type") || "" } }).formData(); } catch { throw new FormError("Invalid form submission."); }
  const seen = new Set<string>();
  for (const [key, value] of data) {
    if (seen.has(key) || seen.size >= 60) throw new FormError("Duplicate or excessive form fields."); seen.add(key);
    if (typeof value === "string") { if (value.length > 10000) throw new FormError("A form field is too long."); }
    else {
      if (!["companyLogo", "businessCard", "gstDoc", "panCard", "bankPassbook", "aadhaar", "attachment"].includes(key)) throw new FormError("Unexpected attachment field.");
      if (value.size) await validateAttachment(value);
    }
  }
  for (const key of ["email", "companyEmail", "contactPersonEmail", "ccEmail1", "ccEmail2"]) {
    const value = data.get(key); if (typeof value === "string" && value && (!isValidEmail(value) || value.length > 254)) throw new FormError("Enter a valid email address.");
  }
  for (const key of ["phone", "companyPhone", "contactNumber", "contactPersonPhone"]) {
    const value = data.get(key); if (typeof value === "string" && value && (!isValidPhone(value) || !/^\+?[\d\s()-]+$/.test(value))) throw new FormError("Enter a valid phone number.");
  }
  for (const key of ["dob", "startDate", "endDate"]) {
    const value = data.get(key); if (typeof value === "string" && value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value)) throw new FormError("Enter a valid date.");
  }
  return data;
}
export async function validateAttachment(file: File) {
  if (file.size > 5 * 1024 * 1024) throw new FormError("Each attachment must be 5 MB or smaller.", 413);
  const bytes = Buffer.from(await file.slice(0, 16).arrayBuffer());
  const valid = (file.type === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-") ||
    (file.type === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ||
    (file.type === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
    (file.type === "image/webp" && bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP");
  if (!valid) throw new FormError("Use a valid PDF, PNG, JPEG or WebP attachment.", 415);
}

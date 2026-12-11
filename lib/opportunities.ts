import { z } from "zod";

export const workModes = ["On-site", "Hybrid", "Remote", "Flexible"] as const;
export const employmentTypes = ["Full-time", "Part-time", "Contract", "Internship", "Freelance"] as const;
const text = (max: number) => z.string().trim().max(max).default("");
const publicURL = z.string().trim().max(2048).refine(value => {
  if (!value) return true;
  try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password; }
  catch { return false; }
}, "Use a complete http or https URL.").default("");

/** Only professional details intended for the public candidate profile. */
export const opportunitySchema = z.object({
  headline: text(160), city: text(100),
  experienceYears: z.number().min(0).max(60).nullable().default(null),
  skills: z.array(z.string().trim().min(1).max(60)).max(24).default([]),
  workMode: z.enum(workModes).default("Flexible"),
  employmentType: z.enum(employmentTypes).default("Full-time"),
  availability: text(100), education: text(2500), experience: text(6000),
  languages: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
  email: z.string().trim().email().max(254).or(z.literal("")).default(""),
  phone: z.string().trim().max(40).refine(value => !value || /^[+\d][\d\s()+.-]{6,39}$/.test(value), "Enter a valid contact phone number.").default(""),
  linkedin: publicURL, portfolio: publicURL,
  resumeId: z.string().uuid().or(z.literal("")).default(""),
  // Used only by the explicit local demonstration seed, never invented candidate claims.
  sample: z.boolean().default(false),
}).strict();
export type OpportunityDetails = z.infer<typeof opportunitySchema>;
export const OPPORTUNITY_PAGE_SIZE = 12;
export type OpportunityFilters = { q: string; city: string; category: string; mode: string; page: number };
export function opportunityFilters(input: Record<string, string | string[] | undefined>): OpportunityFilters {
  const value = (key: string, max = 100) => (typeof input[key] === "string" ? input[key] : "").trim().slice(0, max);
  const raw = value("page"), page = /^\d+$/.test(raw) ? Number(raw) : 1;
  return { q: value("q"), city: value("city"), category: value("category", 80), mode: workModes.includes(value("mode") as typeof workModes[number]) ? value("mode") : "", page: Number.isSafeInteger(page) ? Math.max(1, Math.min(10000, page)) : 1 };
}
export function opportunityHref(filters: OpportunityFilters, page = filters.page) {
  const params = new URLSearchParams();
  for (const key of ["q", "city", "category", "mode"] as const) if (filters[key]) params.set(key, filters[key]);
  if (page > 1) params.set("page", String(page));
  return `/opportunities/talent${params.size ? `?${params}` : ""}`;
}
export function experienceLabel(years: number | null) {
  return years === null ? "Experience on request" : years === 0 ? "Early career" : `${years} ${years === 1 ? "year" : "years"} experience`;
}
export function initials(name: string) { return name.trim().split(/\s+/).filter(Boolean).map(word => Array.from(word)[0]).slice(0, 2).join("").toUpperCase(); }

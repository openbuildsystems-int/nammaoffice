import { z } from "zod";
import { locationDetailsSchema, urlSlugSchema } from "./location-data";
import { videoEmbedUrl } from "../video";
import { opportunitySchema } from "../opportunities";
export const kindSchema = z.enum(["logo", "blog", "news", "case-study", "testimonial", "promotion", "location", "opportunity"]);
export type Kind = z.infer<typeof kindSchema>;
export type { Role } from "./permissions";
export const uuid = z.string().uuid();
const text = (max: number) => z.string().trim().max(max).default("");
const safeURL = z.string().trim().max(2048).refine(v => !v || /^https?:\/\//i.test(v) && (() => { try { return !new URL(v).username && !new URL(v).password; } catch { return false; } })(), "Use a complete http or https URL.").default("");
export type RichNode = { type: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: RichNode[] };
const nodes = new Set(["doc","paragraph","text","heading","bulletList","orderedList","listItem","blockquote","hardBreak","horizontalRule","codeBlock"]);
const marks = new Set(["bold","italic","strike","code","link","underline"]);
export class ContentValidationError extends Error {}
const articleError = (message: string): never => { throw new ContentValidationError(message); };
const object = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const numericAttribute = (value: unknown) => typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
export function validateRichText(value: unknown): RichNode {
  let serialized: string | undefined;
  try { serialized = JSON.stringify(value); }
  catch (error) {
    if (error instanceof RangeError) articleError("This article has too many nested blocks. Simplify its formatting and try again.");
    throw error;
  }
  if (typeof serialized !== "string") articleError("Add valid article content using the editor.");
  if (serialized.length > 150000) articleError("Article content is too long. Shorten it to under 150 KB.");
  let count = 0;
  const visit = (input: unknown, depth: number): RichNode => {
    if (++count > 5000 || depth > 16) articleError("This article has too many nested blocks. Simplify its formatting and try again.");
    if (!object(input)) articleError("Article content could not be read. Remove the affected block and try again.");
    const n = input as RichNode;
    if (!nodes.has(n.type)) articleError("This article contains an unsupported block. Remove it and try again.");
    const out: RichNode = { type: n.type };
    if (n.type === "text") { if (typeof n.text !== "string") articleError("Article text must contain text only."); out.text = n.text; }
    if (n.attrs !== undefined && !object(n.attrs)) articleError("Article formatting could not be read. Clear the affected block's formatting and try again.");
    if (n.type === "heading") out.attrs = { level: [2,3,4].includes(numericAttribute(n.attrs?.level)) ? numericAttribute(n.attrs?.level) : 2 };
    if (n.type === "orderedList") out.attrs = { start: Math.max(1, Math.min(1000, numericAttribute(n.attrs?.start) || 1)) };
    if (n.marks !== undefined) {
      if (!Array.isArray(n.marks)) articleError("Article formatting could not be read. Clear the affected text's formatting and try again.");
      out.marks = n.marks.map(m => {
        if (!object(m) || !marks.has(m.type)) articleError("This article contains unsupported text formatting. Clear it and try again.");
        if (m.attrs !== undefined && !object(m.attrs)) articleError("Article link formatting could not be read. Remove the link and add it again.");
        if (m.type === "link") {
          const href = typeof m.attrs?.href === "string" ? m.attrs.href.trim() : "";
          if (!/^https?:\/\//i.test(href) && !/^mailto:[^\s<>]+@[^\s<>]+$/.test(href)) articleError("Use an http, https or email link in article content.");
          const parsed = safeURL.safeParse(href.startsWith("mailto:") ? "" : href);
          if (!parsed.success) articleError("Use a complete http or https link without a username or password in article content.");
          return { type: "link", attrs: { href: parsed.data || href } };
        }
        return { type: m.type };
      });
    }
    if (n.content !== undefined) { if (!Array.isArray(n.content)) articleError("Article blocks could not be read. Remove the affected block and try again."); out.content = n.content.map(c => visit(c, depth + 1)); }
    return out;
  };
  const result = visit(value, 0); if (result.type !== "doc") articleError("Add valid article content using the editor."); return result;
}
export const blankBody: RichNode = { type: "doc", content: [{ type: "paragraph" }] };
const richTextSchema = z.unknown().default(blankBody).transform((value, context): RichNode => {
  try { return validateRichText(value); }
  catch (error) {
    if (!(error instanceof ContentValidationError)) throw error;
    context.addIssue({ code: "custom", message: error.message });
    return z.NEVER;
  }
});
export const entryDataSchema = z.object({
  opportunity: opportunitySchema.default(() => opportunitySchema.parse({})),
  location: locationDetailsSchema.default(() => locationDetailsSchema.parse({})),
  title: text(180), slug: urlSlugSchema(160),
  excerpt: text(500), body: richTextSchema,
  coverMediaId: uuid.or(z.literal("")).default(""), coverAlt: text(250),
  category: text(80), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date in YYYY-MM-DD format.").or(z.literal("")).default(""),
  authorName: text(120), seoTitle: text(100), seoDescription: text(170), videoUrl: safeURL,
  client: text(160), industry: text(100), centre: text(160), challenge: text(10000), solution: text(10000), results: text(10000),
  metrics: z.array(z.object({ value: text(60), label: text(140) })).max(12).default([]),
  gallery: z.array(uuid).max(30).default([]),
  name: text(160), website: safeURL, mediaId: uuid.or(z.literal("")).default(""), alt: text(250), order: z.number().int().min(0).max(100000).default(0),
  imageOnly: z.boolean().default(false),
  // Older revisions keep their display dates, priority and text-panel behavior.
  promotionMode: z.enum(["poster","advanced"]).default("advanced"),
  posterFrame: z.enum(["auto","portrait","square","landscape"]).default("auto"),
  posterFit: z.enum(["contain","cover"]).default("contain"),
  posterPositionX: z.number().int().min(0).max(100).default(50),
  posterPositionY: z.number().int().min(0).max(100).default(50),
  mobileMediaId: uuid.or(z.literal("")).default(""),
  startsAt: z.string().datetime({offset:true}).or(z.literal("")).default(""),
  endsAt: z.string().datetime({offset:true}).or(z.literal("")).default(""),
  priority: z.number().int().min(0).max(1000).default(0),
  ctaLabel: text(60), ctaUrl: safeURL,
  quote: text(4000), role: text(160), company: text(160),
}).strict();
export type EntryData = z.infer<typeof entryDataSchema>;
/** Poster uploads have one predictable presentation, without hidden legacy settings. */
export function normalizePromotionData(data: EntryData): EntryData {
  if (data.promotionMode !== "poster") return data;
  const title = data.title || "NammaOffice poster";
  const coverAlt = data.coverAlt || title;
  return {
    ...data, title, coverAlt, imageOnly: true,
    posterFrame: "auto", posterFit: "contain", posterPositionX: 50, posterPositionY: 50,
    mobileMediaId: "", startsAt: "", endsAt: "", priority: 0,
    ctaLabel: data.ctaUrl ? (data.ctaLabel || coverAlt || title).slice(0, 60) : "",
  };
}
export const mediaIds = (d: EntryData) => [...new Set([d.mediaId,d.coverMediaId,d.mobileMediaId,...d.gallery].filter(Boolean))];
export function validatePublication(kind: Kind, d: EntryData) {
  if (kind === "logo" && (!d.name || !d.mediaId)) throw new ContentValidationError("Add a client name and a ready logo before publishing.");
  if (kind === "testimonial" && (!d.name || !d.quote)) throw new ContentValidationError("Add the person's name and testimonial before publishing.");
  if (kind === "opportunity") {
    const candidate = d.opportunity;
    if (!d.title || !d.slug || !d.excerpt || !d.category || !candidate.headline || !candidate.city || candidate.experienceYears === null || !candidate.skills.length || !candidate.resumeId) throw new ContentValidationError("Add the candidate name, URL, summary, field of work, professional title, city, years of experience, skills and a PDF resume before publishing.");
  }
  if (!["logo","testimonial","promotion","location","opportunity"].includes(kind)) {
    if (!d.title || !d.slug || !d.excerpt) throw new ContentValidationError("Add a title, URL slug and summary before publishing.");
    if (kind === "case-study" && (!d.client || !d.challenge || !d.solution || !d.results)) throw new ContentValidationError("Complete the client, challenge, solution and results.");
    if (kind !== "case-study" && !JSON.stringify(d.body).includes('"text"')) throw new ContentValidationError("Add article content before publishing.");
  }
  if (kind === "location") {
    const l = d.location;
    if (!d.title || !d.slug || !d.excerpt || !l.cityName || !l.citySlug || !l.address || !l.phone || !l.email || !l.operatingHours) throw new ContentValidationError("Add the centre name, city, address, contact details, opening hours and description.");
    if (!/^[+\d][\d\s()+.-]{6,39}$/.test(l.phone)) throw new ContentValidationError("Enter a valid contact phone number.");
    if ((l.latitude === null) !== (l.longitude === null)) throw new ContentValidationError("Add both map coordinates or leave both blank.");
    if (!l.existingImages.length && !d.gallery.length) throw new ContentValidationError("Add at least one centre photo before publishing.");
  }
  if(kind === "promotion") {
    if(!d.title || !d.coverMediaId || !d.coverAlt)throw new ContentValidationError("Add a promotion title, poster and image description.");
    if(d.endsAt && !Number.isFinite(Date.parse(d.endsAt)))throw new ContentValidationError("Choose a valid display end date.");
    if(d.startsAt && (!Number.isFinite(Date.parse(d.startsAt)) || d.endsAt && Date.parse(d.startsAt)>=Date.parse(d.endsAt)))throw new ContentValidationError("The end date must be after the start date.");
    if((!d.imageOnly && Boolean(d.ctaLabel)!==Boolean(d.ctaUrl)) || (d.imageOnly && d.ctaLabel && !d.ctaUrl))throw new ContentValidationError("Add both a button label and its complete URL, or leave both blank.");
  }
  if (d.date && (Number.isNaN(Date.parse(d.date + "T00:00:00Z")) || new Date(d.date + "T00:00:00Z").toISOString().slice(0,10)!==d.date)) throw new ContentValidationError("Choose a valid date.");
  if (d.videoUrl && !videoEmbedUrl(d.videoUrl)) throw new ContentValidationError("Use a valid HTTPS YouTube or Vimeo video URL.");
  if (d.coverMediaId && !d.coverAlt) throw new ContentValidationError("Describe the cover image for accessibility.");
}

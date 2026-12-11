import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { PDFDocument, PDFName, PDFString, PDFHexString } from "pdf-lib";
import { entryDataSchema, validatePublication } from "../lib/studio/validation";
import { opportunityFilters, opportunityHref, experienceLabel } from "../lib/opportunities";
import { readResume, resumeResponse } from "../lib/studio/opportunity-files";
import { publicSitemap } from "../lib/seo-sitemap";

test("candidate drafts can be incomplete but publication requires a complete profile and resume", () => {
  assert.throws(() => validatePublication("opportunity", entryDataSchema.parse({})), /candidate name/);
  const data = entryDataSchema.parse({ title: "Sample candidate", slug: "sample-candidate", excerpt: "An approved professional summary.", category: "Engineering", opportunity: { headline: "Developer", city: "Salem", experienceYears: 0, skills: ["TypeScript"], resumeId: randomUUID() } });
  assert.doesNotThrow(() => validatePublication("opportunity", data));
  for (const changes of [{ resumeId: "" }, { skills: [] }, { experienceYears: null }, { headline: "" }, { city: "" }]) assert.throws(() => validatePublication("opportunity", { ...data, opportunity: { ...data.opportunity, ...changes } }));
  assert.equal(experienceLabel(0), "Early career"); assert.equal(experienceLabel(1), "1 year experience");
  assert.equal(entryDataSchema.safeParse({ opportunity: { experienceYears: -1 } }).success, false);
  assert.equal(entryDataSchema.safeParse({ opportunity: { linkedin: "javascript:alert(1)" } }).success, false);
  assert.equal(entryDataSchema.safeParse({ opportunity: { portfolio: "https://user:pass@example.com" } }).success, false);
});

test("directory URLs retain filters and normalize hostile, repeated or excessive page values", () => {
  for (const page of ["-3", "2.1", "Infinity", "NaN", "999999999999999999999"]) assert.equal(opportunityFilters({ page }).page, 1);
  assert.equal(opportunityFilters({ page: "99999" }).page, 10000);
  assert.deepEqual(opportunityFilters({ q: ["a", "b"], mode: "invalid" }), { q: "", city: "", category: "", mode: "", page: 1 });
  const filters = opportunityFilters({ q: "React & SQL", city: "Salem", category: "Engineering", mode: "Remote", page: "2" });
  const url = new URL(opportunityHref(filters, 3), "https://nammaoffice.com");
  assert.equal(url.searchParams.get("q"), "React & SQL"); assert.equal(url.searchParams.get("page"), "3"); assert.equal(url.searchParams.get("mode"), "Remote");
  assert.equal(opportunityHref(opportunityFilters({})), "/opportunities/talent");
});

test("PDF validation checks actual contents, size, encryption and executable actions", async () => {
  const pdf = await PDFDocument.create(); pdf.addPage();
  const valid = await readResume(new File([new Uint8Array(await pdf.save())], "../../candidate.pdf", { type: "text/plain" }));
  assert.equal(valid.filename, "candidate.pdf");
  await assert.rejects(() => readResume(new File(["<script>alert(1)</script>"], "resume.pdf", { type: "application/pdf" })), /readable/);
  await assert.rejects(() => readResume(new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.pdf")), /5 MB/);
  await assert.rejects(() => readResume(null), /non-empty/);
  pdf.catalog.set(PDFName.of("OpenAction"), pdf.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('bad')") }));
  await assert.rejects(async () => readResume(new File([new Uint8Array(await pdf.save())], "active.pdf")), /without scripts/);
  const empty = await PDFDocument.create();
  await assert.rejects(async () => readResume(new File([new Uint8Array(await empty.save({ addDefaultPage: false }))], "empty.pdf")), /30 pages/);
  const response = resumeResponse(valid);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.match(response.headers.get("content-disposition")!, /^attachment;/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(resumeResponse(undefined).status, 404);
});

test("ordinary PDF viewing preferences and contact links preserve the uploaded resume", async () => {
  for (const opening of ["direct destination", "indirect destination", "local navigation"]) {
    const pdf = await PDFDocument.create(), page = pdf.addPage();
    const destination = pdf.context.obj([page.ref, "XYZ", null, null, null]);
    pdf.catalog.set(PDFName.of("OpenAction"), opening === "direct destination" ? destination : pdf.context.register(opening === "indirect destination" ? destination : pdf.context.obj({ S: "GoTo", D: destination })));
    pdf.catalog.set(PDFName.of("URI"), pdf.context.register(pdf.context.obj({ Base: PDFString.of("https://example.com/") })));
    page.node.set(PDFName.of("Annots"), pdf.context.obj(["https://example.com/portfolio", "mailto:applicant@example.com", "tel:+919876543210"].map((uri, i) => pdf.context.register(pdf.context.obj({
      Type: "Annot", Subtype: "Link", Rect: [0, i * 20, 200, i * 20 + 15],
      A: { S: "URI", URI: i === 1 ? PDFHexString.fromText(uri) : pdf.context.register(PDFString.of(uri)) },
    })))));
    const bytes = new Uint8Array(await pdf.save());
    const result = await readResume(new File([bytes], "resume.pdf", { type: "application/pdf" }));
    assert.deepEqual(result.content, Buffer.from(bytes), opening);
  }
});

test("accepting normal PDF features still rejects scripts, attachments and unsafe actions", async () => {
  const mutations: ((pdf: PDFDocument) => void | Promise<void>)[] = [
    pdf => { pdf.catalog.set(PDFName.of("OpenAction"), pdf.context.register(pdf.context.obj({ S: "JavaScript", JS: PDFString.of("app.alert('bad')") }))); },
    pdf => { pdf.catalog.set(PDFName.of("AA"), pdf.context.obj({ WC: { S: "JavaScript", JS: PDFString.of("app.alert('bad')") } })); },
    pdf => { pdf.catalog.set(PDFName.of("OpenAction"), pdf.context.obj({ S: "GoTo", D: [pdf.getPage(0).ref, "Fit"], Next: { S: "URI", URI: PDFString.of("https://example.com") } })); },
    pdf => { pdf.getPage(0).node.set(PDFName.of("A"), pdf.context.obj({ S: pdf.context.register(PDFName.of("Launch")), F: PDFString.of("program.exe") })); },
    async pdf => { await pdf.attach(new TextEncoder().encode("attached content"), "attachment.txt"); },
  ];
  for (const mutate of mutations) {
    const pdf = await PDFDocument.create(); pdf.addPage(); await mutate(pdf);
    await assert.rejects(() => pdf.save().then(bytes => readResume(new File([new Uint8Array(bytes)], "active.pdf"))), /without scripts/);
  }
  for (const uri of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hello"]) {
    const pdf = await PDFDocument.create();
    pdf.addPage().node.set(PDFName.of("A"), pdf.context.obj({ S: "URI", URI: pdf.context.register(PDFHexString.fromText(uri)) }));
    await assert.rejects(() => pdf.save().then(bytes => readResume(new File([new Uint8Array(bytes)], "unsafe-link.pdf"))), /unsupported link/);
  }
});

test("resume errors distinguish unreadable, password-protected and over-limit PDFs", async () => {
  await assert.rejects(() => readResume(new File(["not a PDF"], "resume.pdf")), /could not be read/);
  const encrypted = await PDFDocument.create(); encrypted.addPage();
  encrypted.context.trailerInfo.Encrypt = encrypted.context.register(encrypted.context.obj({ Filter: "Standard", V: 1, R: 2 }));
  await assert.rejects(() => encrypted.save().then(bytes => readResume(new File([new Uint8Array(bytes)], "protected.pdf"))), /password-protected/);
  const pdf = await PDFDocument.create(); for (let i = 0; i < 30; i++) pdf.addPage();
  await readResume(new File([new Uint8Array(await pdf.save())], "30-pages.pdf"));
  pdf.addPage();
  await assert.rejects(() => pdf.save().then(bytes => readResume(new File([new Uint8Array(bytes)], "31-pages.pdf"))), /31 pages.*1 to 30 pages/);
});

test("sitemap includes jobs and initiatives without the private talent directory", () => {
  const paths = publicSitemap([], [], [], [], [{slug:"software-engineer",published_at:"2026-12-09"}]).map(item => new URL(item.url).pathname);
  for (const path of ["/opportunities", "/sherise", "/ishoot", "/opportunities/jobs/software-engineer"]) assert(paths.includes(path));
  assert(!paths.includes("/opportunities/talent"));
  assert(paths.filter(path => path.startsWith("/opportunities/")).every(path => path.startsWith("/opportunities/jobs/")));
});

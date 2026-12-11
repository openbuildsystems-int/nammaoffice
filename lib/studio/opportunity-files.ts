import { createHash, randomUUID } from "node:crypto";
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFStream, PDFString, PDFHexString, EncryptedPDFError, type PDFObject } from "pdf-lib";
import type { PoolClient } from "pg";
import { StudioError, lockActor, requireModule, type Actor } from "./access";
import { query, transaction } from "./db";

export const resumeLimit = 5 * 1024 * 1024;
export async function readResume(value: FormDataEntryValue | null) {
  if (!(value instanceof File) || !value.size) throw new StudioError("Choose a non-empty PDF resume.", 422);
  if (value.size > resumeLimit) throw new StudioError("The resume must be 5 MB or smaller.", 413);
  const content = Buffer.from(await value.arrayBuffer());
  try {
    if (content.subarray(0, 5).toString() !== "%PDF-") throw new Error("Not PDF");
    const pdf = await PDFDocument.load(content, { ignoreEncryption: false, throwOnInvalidObject: true, updateMetadata: false });
    const pages = pdf.getPageCount();
    if (!pages || pages > 30) throw new StudioError(`This PDF has ${pages} pages. Upload a resume with 1 to 30 pages.`, 422);
    const activePDF = () => new StudioError("Upload a PDF without scripts, interactive actions or attached files. Export a plain PDF and try again.", 422);
    const resolve = (object: PDFObject | undefined) => pdf.context.lookup(object);
    const nameOf = (object: PDFObject | undefined) => {
      const resolved = resolve(object);
      return resolved instanceof PDFName ? resolved.decodeText() : undefined;
    };
    function inspectLink(object: PDFObject | undefined, base = false) {
      const value = resolve(object);
      if (!(value instanceof PDFString || value instanceof PDFHexString) || !(base ? /^https?:\/\//i : /^(https?:\/\/|mailto:|tel:)/i).test(value.decodeText().trim())) {
        throw new StudioError("This PDF contains an unsupported link. Export it as a new PDF and try again.", 422);
      }
    }
    const seen = new Set<PDFObject>();
    function inspect(object: PDFObject, depth = 0) {
      if (seen.has(object)) return;
      if (depth > 100) throw new Error("Invalid nesting");
      seen.add(object);
      if (object instanceof PDFStream) inspect(object.dict, depth + 1);
      if (object instanceof PDFArray) object.asArray().forEach(item => inspect(item, depth + 1));
      if (object instanceof PDFDict) {
        if (["JS", "JavaScript", "AA", "EmbeddedFiles", "EF", "XFA", "RichMediaContent"].some(key => object.has(PDFName.of(key)))) throw activePDF();
        if (nameOf(object.get(PDFName.of("Type"))) === "EmbeddedFile" || nameOf(object.get(PDFName.of("Subtype"))) === "FileAttachment") throw activePDF();
        // Exporters use OpenAction for an initial page/zoom as well as executable actions.
        // Permit only a destination or a local GoTo, never an automatic external action.
        const opening = resolve(object.get(PDFName.of("OpenAction")));
        if (object.has(PDFName.of("OpenAction")) && !(opening instanceof PDFArray || opening instanceof PDFDict && nameOf(opening.get(PDFName.of("S"))) === "GoTo" && !opening.has(PDFName.of("Next")))) throw activePDF();
        const action = nameOf(object.get(PDFName.of("S")));
        if (action && ["JavaScript", "Launch", "SubmitForm", "ImportData", "GoToR", "GoToE", "Rendition", "RichMediaExecute"].includes(action)) throw activePDF();
        const uri = resolve(object.get(PDFName.of("URI")));
        if (object.has(PDFName.of("URI"))) {
          // The catalog's URI dictionary supplies a base URL; link actions contain a string.
          if (uri instanceof PDFDict && nameOf(object.get(PDFName.of("Type"))) === "Catalog") {
            if (uri.has(PDFName.of("Base"))) inspectLink(uri.get(PDFName.of("Base")), true);
          } else inspectLink(uri);
        }
        object.entries().forEach(([, child]) => inspect(child, depth + 1));
      }
    }
    pdf.context.enumerateIndirectObjects().forEach(([, object]) => inspect(object));
  } catch (error) {
    if (error instanceof StudioError) throw error;
    // pdf-lib's ES5 Error subclass can lose its prototype, so also compare its exact message.
    if (error instanceof EncryptedPDFError || error instanceof Error && error.message === new EncryptedPDFError().message) throw new StudioError("This PDF is password-protected. Remove its password or export an unencrypted copy, then upload it again.", 422);
    throw new StudioError("This PDF could not be read. Export or save a readable PDF and try again.", 422);
  }
  const name = value.name.split(/[\\/]/).at(-1)!.replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 120) || "resume";
  return { id: randomUUID(), filename: `${name}.pdf`, content, hash: createHash("sha256").update(content).digest("hex") };
}

export async function validateOpportunityResume(db: PoolClient, entryId: string, resumeId: string) {
  if (!resumeId) return;
  const { rowCount } = await db.query("SELECT id FROM studio_opportunity_resumes WHERE id=$1 AND entry_id=$2", [resumeId, entryId]);
  if (!rowCount) throw new StudioError("Upload a resume for this candidate before saving.", 422);
}

export async function uploadResume(actor: Actor, entryId: string, file: FormDataEntryValue | null) {
  requireModule(actor, "opportunities");
  const upload = await readResume(file);
  return transaction(async db => {
    actor = await lockActor(db, actor); requireModule(actor, "opportunities");
    const { rows: [entry] } = await db.query("SELECT kind,deleted_at FROM studio_entries WHERE id=$1 FOR UPDATE", [entryId]);
    if (!entry || entry.kind !== "opportunity" || entry.deleted_at) throw new StudioError("Save or restore the candidate profile before uploading a resume.", 404);
    await db.query("INSERT INTO studio_opportunity_resumes(id,entry_id,filename,content,sha256,uploaded_by) VALUES($1,$2,$3,$4,$5,$6)", [upload.id, entryId, upload.filename, upload.content, upload.hash, actor.id]);
    await db.query("INSERT INTO studio_audit(actor_id,action,entity_id,detail) VALUES($1,'opportunity.resume-upload',$2,$3)", [actor.id, entryId, JSON.stringify({ resumeId: upload.id })]);
    return { id: upload.id, filename: upload.filename, bytes: upload.content.length };
  });
}

type Resume = { filename: string; content: Buffer };
export async function publishedResume(actor: Actor, entryId: string) {
 return transaction(async db => {
  actor = await lockActor(db, actor); requireModule(actor, "opportunities");
  const {rows: [resume]} = await db.query<Resume>(`SELECT f.filename,f.content FROM studio_entries e
    JOIN studio_revisions r ON r.id=e.published_revision
    JOIN studio_opportunity_resumes f ON f.id::text=r.data->'opportunity'->>'resumeId' AND f.entry_id=e.id
    WHERE e.id=$1 AND e.kind='opportunity' AND e.deleted_at IS NULL`, [entryId]);
  return resume;
 });
}
export async function staffResume(actor: Actor, entryId: string, fileId: string) {
  requireModule(actor, "opportunities");
  const [resume] = await query<Resume>(`SELECT f.filename,f.content FROM studio_opportunity_resumes f
    JOIN studio_entries e ON e.id=f.entry_id WHERE f.entry_id=$1 AND f.id=$2 AND e.kind='opportunity' AND e.deleted_at IS NULL`, [entryId, fileId]);
  return resume;
}
export function resumeResponse(resume: Resume | undefined) {
  if (!resume) return new Response("Resume not found.", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  return new Response(new Uint8Array(resume.content), { headers: {
    "Content-Type": "application/pdf", "Content-Length": String(resume.content.length),
    "Content-Disposition": `attachment; filename="resume.pdf"; filename*=UTF-8''${encodeURIComponent(resume.filename)}`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex, nofollow",
    "Content-Security-Policy": "sandbox; default-src 'none'",
  } });
}

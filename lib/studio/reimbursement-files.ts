import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFStream, type PDFObject } from 'pdf-lib';
import { StudioError } from './access';

export const reimbursementFileLimit = 10 * 1024 * 1024;
export type ReimbursementUpload = { id: string; filename: string; mime: string; data: Buffer; hash: string };
export async function readReimbursementUpload(value: FormDataEntryValue | null): Promise<ReimbursementUpload | null> {
  if (value === null || value instanceof File && !value.size && !value.name) return null;
  if (!(value instanceof File) || !value.size) throw new StudioError('Choose a non-empty invoice or payment receipt.', 422);
  if (value.size > reimbursementFileLimit) throw new StudioError('Each invoice or receipt must be 10 MB or smaller.', 413);
  const data = Buffer.from(await value.arrayBuffer());
  let mime: string, extension: string;
  if (data.subarray(0, 5).toString() === '%PDF-') {
    try {
      const pdf = await PDFDocument.load(data, { ignoreEncryption: false, throwOnInvalidObject: true, updateMetadata: false });
      if (!pdf.getPageCount()) throw new Error('Empty PDF');
      // Financial evidence must not contain executable actions or attached files.
      const seen = new Set<PDFObject>();
      function inspect(object: PDFObject, depth = 0) {
        if (seen.has(object)) return;
        if (depth > 100) throw new Error('Invalid nesting');
        seen.add(object);
        if (object instanceof PDFStream) inspect(object.dict, depth + 1);
        if (object instanceof PDFArray) object.asArray().forEach(item => inspect(item, depth + 1));
        if (object instanceof PDFDict) {
          if (['JS','JavaScript','AA','OpenAction','EmbeddedFiles'].some(key => object.has(PDFName.of(key)))) throw new Error('Active PDF');
          if (object.get(PDFName.of('Type'))?.toString() === '/EmbeddedFile') throw new Error('Embedded file');
          const action = object.get(PDFName.of('S'));
          if (action instanceof PDFName && ['JavaScript','Launch','SubmitForm','ImportData','GoToR'].includes(action.decodeText())) throw new Error('Active PDF');
          object.entries().forEach(([, value]) => inspect(value, depth + 1));
        }
      }
      pdf.context.enumerateIndirectObjects().forEach(([, object]) => inspect(object));
      mime = 'application/pdf'; extension = 'pdf';
    } catch { throw new StudioError('Upload a readable, unencrypted PDF without scripts or attached files, or a PNG/JPG/WebP image.', 422); }
  } else {
    try {
      const image = sharp(data, { limitInputPixels: 24_000_000, failOn: 'warning' });
      const meta = await image.metadata();
      if (!['jpeg','png','webp'].includes(meta.format || '') || (meta.pages ?? 1) !== 1) throw new Error('Unsupported image');
      await image.stats(); // Decode, rather than trusting the filename or MIME header.
      extension = meta.format === 'jpeg' ? 'jpg' : meta.format!;
      mime = `image/${meta.format}`;
    } catch { throw new StudioError('Upload a readable PDF, PNG, JPG or WebP file (images up to 24 megapixels).', 422); }
  }
  const basename = value.name.split(/[\\/]/).at(-1)!.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 140) || 'document';
  return { id: randomUUID(), filename: `${basename}.${extension}`, mime, data, hash: createHash('sha256').update(data).digest('hex') };
}

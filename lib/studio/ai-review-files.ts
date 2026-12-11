import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { fromBufferPromise } from 'yauzl';
import { DOMParser, type Node as XmlNode } from '@xmldom/xmldom';
import { StudioError } from './access';
import { readReimbursementUpload } from './reimbursement-files';

export const reviewFileLimit = 10 * 1024 * 1024;
export type ReviewUpload = { filename: string; mime: string; data: Buffer; hash: string; text: string; pages: number | null; warnings: string[] };
export async function extractReviewDocx(data: Buffer) {
  const zip = await fromBufferPromise(data, { lazyEntries: true, validateEntrySizes: true, strictFileNames: true });
  let size = 0, count = 0;
  const names = new Set<string>(), parts = new Map<string,string>();
  let pictures = false, changes = false;
  try {
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      size += entry.uncompressedSize;
      if (++count > 1000 || size > 30*1024*1024 || names.has(name) || entry.isEncrypted()) throw new Error('Unsafe archive');
      names.add(name);
      if (/vbaProject|embeddings\/|activeX\//i.test(name)) throw new Error('Embedded executable content');
      if (name.startsWith('word/media/')) pictures = true;
      if (!/^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name) && name !== '[Content_Types].xml') continue;
      if (entry.uncompressedSize > 2*1024*1024) throw new Error('Large XML');
      const stream = await zip.openReadStreamPromise(entry), chunks: Buffer[] = [];
      let actual = 0;
      for await (const chunk of stream) { actual += chunk.length; if (actual > 2*1024*1024) { stream.destroy(); throw new Error('Large XML'); } chunks.push(chunk); }
      const xml = Buffer.concat(chunks).toString('utf8');
      if (/<!DOCTYPE|<!ENTITY|macroEnabled|<\w*:altChunk\b/i.test(xml)) throw new Error('Unsupported document content');
      parts.set(name, xml);
    }
  } finally { zip.close(); }
  if (!parts.has('word/document.xml') || !parts.get('[Content_Types].xml')?.includes('wordprocessingml.document.main+xml')) throw new Error('Not a Word document');
  const blocks: string[] = [];
  for (const [name,xml] of [...parts].filter(([n])=>n.startsWith('word/')).sort(([a],[b])=>a.localeCompare(b))) {
    const doc = new DOMParser({ onError: () => { throw new Error('Malformed Word XML'); } }).parseFromString(xml,'text/xml');
    if (doc.getElementsByTagNameNS('*','del').length || doc.getElementsByTagNameNS('*','ins').length) changes = true;
    const paragraphs = doc.getElementsByTagNameNS('*','p');
    function contents(node: XmlNode): string {
      if ('localName' in node && node.localName === 'del') return '';
      if ('localName' in node && node.localName === 't') return node.textContent ?? '';
      if ('localName' in node && ['tab','br','cr'].includes(String(node.localName))) return ' ';
      let result = ''; for (let child = node.firstChild; child; child = child.nextSibling) result += contents(child);
      return result;
    }
    for (let i=0;i<paragraphs.length;i++) {
      const text = contents(paragraphs[i]).trim();
      if (text) blocks.push(`[${name.replace('word/','').replace('.xml','')}, paragraph ${i+1}] ${text}`);
    }
  }
  const text = blocks.join('\n');
  if (text.length < 20) throw new StudioError('This Word document has too little readable text. Export it as PDF to review scanned content.',422);
  if (text.length > 100000) throw new StudioError('This Word document is too long for one review. Split it into documents with fewer than 100,000 characters.',422);
  const warnings = ['Word review covers text, tables, headers, footers and notes. Page layout and text inside images are not reviewed; upload a PDF to include them.'];
  if (pictures) warnings.push('This Word document contains images. Their contents are outside this review.');
  if (changes) warnings.push('Tracked changes were found. Inserted text is included and deleted text is excluded; accept or reject changes before finalizing the document.');
  return { text, warnings };
}
export async function readReviewUpload(value: FormDataEntryValue | null): Promise<ReviewUpload> {
  if (!(value instanceof File) || !value.size) throw new StudioError('Choose an agreement or proposal in PDF or DOCX format.',422);
  if (value.size > reviewFileLimit) throw new StudioError('Documents must be 10 MB or smaller.',413);
  const data = Buffer.from(await value.arrayBuffer());
  const basename = value.name.split(/[\\/]/).at(-1)!.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0,120) || 'document';
  const base = { data, hash: createHash('sha256').update(data).digest('hex') };
  if (data.subarray(0,5).toString() === '%PDF-') {
    try {
      await readReimbursementUpload(value);
      const pdf = await PDFDocument.load(data,{updateMetadata:false}), pages = pdf.getPageCount();
      if (pages > 50) throw new StudioError('Split this PDF into files of at most 50 pages for a thorough review.',422);
      return { ...base, filename: `${basename}.pdf`, mime: 'application/pdf', text: '', pages, warnings: [] };
    } catch (error) { if (error instanceof StudioError && error.message.startsWith('Split')) throw error; throw new StudioError('Upload a readable, unencrypted PDF without scripts or attached files.',422); }
  }
  if (data.subarray(0,4).equals(Buffer.from([80,75,3,4]))) {
    try { return { ...base, ...await extractReviewDocx(data), filename: `${basename}.docx`, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pages: null }; }
    catch (error) { if (error instanceof StudioError) throw error; throw new StudioError('Upload a readable DOCX without macros or embedded files. Export older Word files as PDF or DOCX.',422); }
  }
  throw new StudioError('Only PDF and DOCX documents are supported.',422);
}

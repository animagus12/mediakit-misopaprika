import "server-only";
import { PDFDocument } from "pdf-lib";
import type { AttachmentPrintPage, AttachmentPrintPayload, PdfAttachment } from "@/lib/pdfAttachments";

// Puts a document's attachments after its last page (lib/pdfAttachments.ts).

// Per file. Receipts are photos and shop PDFs; a slow host shouldn't hold the
// whole download hostage.
const FETCH_TIMEOUT_MS = 10_000;
// A phone photo is a few megabytes; anything far beyond that isn't a receipt.
const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

interface DownloadedFile {
  bytes: Uint8Array;
  contentType: string;
}

/** The file at `url`, or null when it can't be had in time or is too big to be a receipt. */
async function download(url: string): Promise<DownloadedFile | null> {
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) return null;
    if (Number(response.headers.get("content-length")) > MAX_ATTACHMENT_BYTES) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_ATTACHMENT_BYTES) return null;
    return { bytes, contentType: (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase() };
  } catch {
    return null;
  }
}

// "%PDF-", which a PDF may put a little way in rather than at byte 0.
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d];
const PDF_SIGNATURE_WINDOW = 1024;

function looksLikePdf(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, PDF_SIGNATURE_WINDOW) - PDF_SIGNATURE.length;
  for (let start = 0; start <= end; start++) {
    if (PDF_SIGNATURE.every((byte, offset) => bytes[start + offset] === byte)) return true;
  }
  return false;
}

/**
 * The PDF's pages to copy, or null when they can't be: damaged, or
 * encrypted, whose pages would copy over as unreadable noise.
 */
async function loadPdf(bytes: Uint8Array): Promise<PDFDocument | null> {
  try {
    const pdf = await PDFDocument.load(bytes);
    return pdf.getPageCount() > 0 ? pdf : null;
  } catch {
    return null;
  }
}

function toDataUrl({ bytes, contentType }: DownloadedFile): string {
  return `data:${contentType};base64,${Buffer.from(bytes).toString("base64")}`;
}

/** Where each attachment's pages come from: its own PDF, or the page drawn for it. */
type AttachmentPages = { pdf: PDFDocument } | { drawnPage: number };

/**
 * `document` with every attachment after its last page, in the order given.
 *
 * A PDF goes in page for page. An image, or a file that can't be read, is one
 * A4 page that `drawPages` makes, all of them in one go: it answers a PDF with
 * exactly one page per AttachmentPrintPage, in order.
 */
export async function appendAttachments(
  document: Uint8Array,
  attachments: PdfAttachment[],
  drawPages: (payload: AttachmentPrintPayload) => Promise<Uint8Array>
): Promise<Uint8Array> {
  if (attachments.length === 0) return document;

  const files = await Promise.all(attachments.map((attachment) => download(attachment.url)));
  const toDraw: AttachmentPrintPage[] = [];
  const sources: AttachmentPages[] = [];
  for (const [index, attachment] of attachments.entries()) {
    const file = files[index];
    const pdf = file && looksLikePdf(file.bytes) ? await loadPdf(file.bytes) : null;
    if (pdf) {
      sources.push({ pdf });
      continue;
    }
    const image = file && file.contentType.startsWith("image/") ? toDataUrl(file) : null;
    sources.push({ drawnPage: toDraw.length });
    toDraw.push({ caption: attachment.caption, url: attachment.url, image });
  }

  const drawn =
    toDraw.length > 0 ? await PDFDocument.load(await drawPages({ pages: toDraw })) : await PDFDocument.create();
  if (drawn.getPageCount() !== toDraw.length) {
    throw new Error(`Drew ${drawn.getPageCount()} attachment pages for ${toDraw.length} attachments`);
  }

  // The document's own title and dates stay as the browser wrote them.
  const merged = await PDFDocument.load(document, { updateMetadata: false });
  for (const source of sources) {
    const pages =
      "pdf" in source
        ? await merged.copyPages(source.pdf, source.pdf.getPageIndices())
        : await merged.copyPages(drawn, [source.drawnPage]);
    for (const page of pages) merged.addPage(page);
  }
  return merged.save();
}

// Files a PDF carries after the document's last page, such as the receipts at
// the end of a deal's invoice (see lib/invoicePrint.ts).
//
// The server merges them in (services/pdfAttachments.server.ts): a PDF's own
// pages are copied as they are, and anything else is drawn, one A4 page each,
// by the attachments print page in the same headless browser that drew the
// document (components/common/AttachmentPrintView.tsx). A file that can't be
// read gets a page saying so, with its link, so the PDF never comes out a
// receipt short without anyone noticing.

/** A file to put after a document's last page. */
export interface PdfAttachment {
  /** https address of the file. */
  url: string;
  /** What it is, printed above an image or a file that couldn't be read. A PDF's own pages go in as they are. */
  caption: string;
}

export const ATTACHMENT_PRINT_PATH = "/print/attachments";

/** One page the attachments print page draws. */
export interface AttachmentPrintPage {
  caption: string;
  url: string;
  /** The image as a data: URL, or null when the file couldn't be read: the page then says so and links it. */
  image: string | null;
}

/** The contract between the PDF service and the attachments print page. */
export interface AttachmentPrintPayload {
  pages: AttachmentPrintPage[];
}

function isAttachmentPrintPage(value: unknown): value is AttachmentPrintPage {
  if (typeof value !== "object" || value === null) return false;
  const page = value as Record<string, unknown>;
  return (
    typeof page.caption === "string" &&
    typeof page.url === "string" &&
    (page.image === null || (typeof page.image === "string" && page.image.startsWith("data:image/")))
  );
}

export function isAttachmentPrintPayload(value: unknown): value is AttachmentPrintPayload {
  if (typeof value !== "object" || value === null) return false;
  const { pages } = value as Record<string, unknown>;
  return Array.isArray(pages) && pages.length > 0 && pages.every(isAttachmentPrintPage);
}

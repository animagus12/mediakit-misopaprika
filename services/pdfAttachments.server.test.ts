import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { AttachmentPrintPayload } from "@/lib/pdfAttachments";
import { appendAttachments } from "./pdfAttachments.server";

const A4: [number, number] = [595, 842];

/** A PDF whose pages are the given sizes, so each can be told apart once merged. */
async function pdfOf(sizes: [number, number][]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (const size of sizes) pdf.addPage(size);
  return pdf.save();
}

async function pageSizes(bytes: Uint8Array): Promise<[number, number][]> {
  const pdf = await PDFDocument.load(bytes);
  return pdf.getPages().map((page) => [page.getWidth(), page.getHeight()]);
}

const url = (name: string) => `https://store.public.blob.vercel-storage.com/${name}`;
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Answers each receipt address as stored; anything else is a 404. */
function serve(files: Record<string, { body: Uint8Array; type: string }>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const file = files[input];
      return file
        ? new Response(file.body.slice(), { headers: { "content-type": file.type } })
        : new Response("Not found", { status: 404 });
    })
  );
}

/** Draws one page per attachment page, each `100 + its index` points wide. */
function drawPagesSpy() {
  return vi.fn(async (payload: AttachmentPrintPayload) => pdfOf(payload.pages.map((_, index) => [100 + index, 100])));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("appendAttachments", () => {
  it("leaves a document with nothing attached as it is", async () => {
    const document = await pdfOf([A4]);
    const drawPages = drawPagesSpy();
    expect(await appendAttachments(document, [], drawPages)).toBe(document);
    expect(drawPages).not.toHaveBeenCalled();
  });

  it("copies a PDF in page for page and draws everything else, in the order given", async () => {
    serve({
      [url("shop.pdf")]: { body: await pdfOf([[300, 300], [301, 301]]), type: "application/pdf" },
      [url("slip.png")]: { body: PNG_BYTES, type: "image/png" },
      [url("locked.pdf")]: { body: new TextEncoder().encode("%PDF-1.7 not really a PDF"), type: "application/pdf" },
    });
    const drawPages = drawPagesSpy();

    const merged = await appendAttachments(
      await pdfOf([A4, A4]),
      [
        { url: url("slip.png"), caption: "Receipt · Slip" },
        { url: url("shop.pdf"), caption: "Receipt · Shop" },
        { url: url("gone.jpg"), caption: "Receipt · Gone" },
        { url: url("locked.pdf"), caption: "Receipt · Locked" },
      ],
      drawPages
    );

    expect(await pageSizes(merged)).toEqual([A4, A4, [100, 100], [300, 300], [301, 301], [101, 100], [102, 100]]);
    expect(drawPages).toHaveBeenCalledTimes(1);
    expect(drawPages.mock.calls[0][0]).toEqual({
      pages: [
        { caption: "Receipt · Slip", url: url("slip.png"), image: `data:image/png;base64,${Buffer.from(PNG_BYTES).toString("base64")}` },
        // A missing file and a PDF that won't open get a page with their link.
        { caption: "Receipt · Gone", url: url("gone.jpg"), image: null },
        { caption: "Receipt · Locked", url: url("locked.pdf"), image: null },
      ],
    });
  });

  it("draws nothing when every attachment is a PDF", async () => {
    serve({ [url("shop.pdf")]: { body: await pdfOf([[300, 300]]), type: "application/pdf" } });
    const drawPages = drawPagesSpy();
    const merged = await appendAttachments(await pdfOf([A4]), [{ url: url("shop.pdf"), caption: "" }], drawPages);
    expect(await pageSizes(merged)).toEqual([A4, [300, 300]]);
    expect(drawPages).not.toHaveBeenCalled();
  });

  it("refuses to guess when the drawn pages don't line up with the attachments", async () => {
    serve({ [url("slip.png")]: { body: PNG_BYTES, type: "image/png" } });
    await expect(
      appendAttachments(await pdfOf([A4]), [{ url: url("slip.png"), caption: "" }], async () => pdfOf([A4, A4]))
    ).rejects.toThrow("Drew 2 attachment pages for 1 attachments");
  });
});

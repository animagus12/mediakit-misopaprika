import { describe, expect, it } from "vitest";
import { isAttachmentPrintPayload } from "./pdfAttachments";

const page = {
  caption: "Receipt · Courier · ₹ 200 · 12.11.2026",
  url: "https://store.public.blob.vercel-storage.com/slip.jpg",
  image: "data:image/jpeg;base64,/9j/",
};

describe("isAttachmentPrintPayload", () => {
  it("accepts pages with an image or with none", () => {
    expect(isAttachmentPrintPayload({ pages: [page, { ...page, image: null }] })).toBe(true);
  });

  it("refuses an image that isn't an inline image", () => {
    expect(isAttachmentPrintPayload({ pages: [{ ...page, image: "https://example.com/slip.jpg" }] })).toBe(false);
    expect(isAttachmentPrintPayload({ pages: [{ ...page, image: "data:text/html;base64,PGI+" }] })).toBe(false);
  });

  it("refuses anything that isn't a list of pages", () => {
    expect(isAttachmentPrintPayload(null)).toBe(false);
    expect(isAttachmentPrintPayload({ pages: [] })).toBe(false);
    expect(isAttachmentPrintPayload({ pages: [{ ...page, caption: 5 }] })).toBe(false);
  });
});

"use client";

import { useEffect, useState } from "react";
import { usePrintPayload } from "@/hooks/use-print-payload";
import { isAttachmentPrintPayload, type AttachmentPrintPage } from "@/lib/pdfAttachments";
import { PRINT_READY_ATTRIBUTE } from "@/lib/printPdf";
import styles from "./AttachmentPrintView.module.css";

// A receipt is read, not admired: about 240 dpi across an A4 page is plenty,
// and a 12-megapixel phone photo printed as it is would make the PDF too big
// to send.
const MAX_EDGE_PX = 2000;
const JPEG_QUALITY = 0.82;

/**
 * The image, shrunk to print size and re-encoded as a JPEG, which the PDF
 * keeps as it is (a PNG or WebP would be stored uncompressed). Null when the
 * browser can't decode it, such as a HEIC photo.
 */
async function toPrintImage(source: string): Promise<string | null> {
  const image = new Image();
  image.src = source;
  try {
    await image.decode();
  } catch {
    return null;
  }
  const { naturalWidth: width, naturalHeight: height } = image;
  if (!width || !height) return null;
  const scale = Math.min(1, MAX_EDGE_PX / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) return null;
  // A transparent screenshot would otherwise come out on black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", JPEG_QUALITY);
}

function attachmentsTitle() {
  return "Attachments";
}

function AttachmentSheet({ page, image }: { page: AttachmentPrintPage; image: string | null }) {
  return (
    <section className={styles.sheet}>
      <p className={styles.caption}>{page.caption}</p>
      {image ? (
        <div className={styles.frame}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL drawn into a PDF, not a page image */}
          <img className={styles.image} src={image} alt={page.caption} />
        </div>
      ) : (
        <div className={styles.missing}>
          <p>This file couldn&apos;t be added to the PDF. It is here:</p>
          <a className={styles.link} href={page.url}>
            {page.url}
          </a>
        </div>
      )}
    </section>
  );
}

/**
 * One A4 page per attachment, exactly one each, as the PDF service merges
 * them by position (services/pdfAttachments.server.ts): the image under its
 * caption, or a note with the file's link when it couldn't be read.
 */
export function AttachmentPrintView() {
  const { payload, ready } = usePrintPayload(isAttachmentPrintPayload, attachmentsTitle);
  const [images, setImages] = useState<(string | null)[] | null>(null);
  const [decoded, setDecoded] = useState(false);

  useEffect(() => {
    if (!payload) return;
    let cancelled = false;
    void Promise.all(payload.pages.map((page) => (page.image ? toPrintImage(page.image) : null))).then(
      (result) => {
        if (!cancelled) setImages(result);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [payload]);

  // The shrunk images are new <img> elements: printed before they decode,
  // they would come out blank.
  useEffect(() => {
    if (!images) return;
    let cancelled = false;
    void Promise.all(Array.from(document.images, (image) => image.decode().catch(() => undefined))).then(() => {
      if (!cancelled) setDecoded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [images]);

  if (!payload || !images) return null;

  return (
    <div {...(ready && decoded ? { [PRINT_READY_ATTRIBUTE]: "" } : {})}>
      {payload.pages.map((page, index) => (
        <AttachmentSheet key={index} page={page} image={images[index]} />
      ))}
    </div>
  );
}

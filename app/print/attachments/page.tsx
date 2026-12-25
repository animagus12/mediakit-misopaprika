import type { Metadata } from "next";
import { AttachmentPrintView } from "@/components/common/AttachmentPrintView";

export const metadata: Metadata = {
  title: "Attachments PDF - @misopaprika",
  robots: { index: false, follow: false },
};

// Opened only by the PDF service's headless browser, which hands it the
// images to draw after a document's last page (services/printPdf.server.ts).
// Nothing to show otherwise.
export default function AttachmentPrintPage() {
  return <AttachmentPrintView />;
}

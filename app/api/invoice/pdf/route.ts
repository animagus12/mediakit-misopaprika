import { invoiceReceipts } from "@/lib/expenses";
import { INVOICE_PRINT_PATH, invoicePdfFilename, isInvoicePrintPayload, receiptAttachments } from "@/lib/invoicePrint";
import { createPrintPdfRoute } from "@/lib/printPdfRoute.server";
import { readExpenseRecords } from "@/repositories/expenseRecords.server";

// A cold start unpacks and launches Chromium before rendering.
export const maxDuration = 60;

/**
 * POST an InvoicePrintPayload: the invoice as it stands in the editor, saved
 * or not, comes back as an A4 PDF download, ending with the receipts for what
 * the deal's brand pays back.
 */
export const POST = createPrintPdfRoute({
  path: INVOICE_PRINT_PATH,
  isPayload: isInvoicePrintPayload,
  filename: (payload) => invoicePdfFilename(payload.state.invoiceNo),
  invalidPayloadError: "That isn't an invoice the PDF can be made from.",
  logLabel: "Invoice",
  attachments: async ({ campaignId }) =>
    campaignId ? receiptAttachments(invoiceReceipts(await readExpenseRecords(), campaignId)) : [],
});

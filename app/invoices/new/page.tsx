import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AppShell from "@/components/common/AppShell";
import { InvoiceGenerator } from "@/components/invoice/InvoiceGenerator";
import { buildCampaignInvoice } from "@/lib/campaignInvoice";
import { primaryContactForBrand } from "@/lib/contacts";
import { invoiceReceiptDeal, type InvoiceReceiptDeal } from "@/lib/expenses";
import {
  buildInvoiceBrandOptions,
  buildInvoiceEditorJobOptions,
  findEditorJobHolder,
  reservedInvoiceNumbers,
  resolveCampaignInvoice,
  todayISO,
  toInvoiceLinkedCampaign,
  type InvoiceLinkedCampaign,
} from "@/lib/invoice";
import { nextInvoiceNo } from "@/lib/usageInvoice";
import { campaignRepository } from "@/repositories/campaignRepository";
import { getInvoiceData } from "@/repositories/invoice.writer.server";
import { getInvoices } from "@/repositories/invoices.writer.server";
import { getBrands } from "@/repositories/brands.writer.server";
import { getContacts } from "@/repositories/contacts.writer.server";
import { getEditorTransactions } from "@/repositories/editorTransactions.writer.server";
import { getMediaKitData } from "@/repositories/mediakit.writer.server";
import type { NewInvoice } from "@/repositories/invoices";

export const metadata: Metadata = {
  title: "New invoice - @misopaprika",
  robots: { index: false, follow: false },
};

interface NewInvoicePageProps {
  searchParams: Promise<{ brandId?: string; campaign?: string; client?: string; campaignId?: string }>;
}

export default async function NewInvoicePage({ searchParams }: NewInvoicePageProps) {
  const { brandId, campaign, client, campaignId } = await searchParams;
  // All three reads start together and share one round trip. The optional
  // two settle their own failure as they start, so neither can go unhandled
  // while the defaults are awaited.
  const handleRead = getMediaKitData().then(
    (kit) => kit.header.handle,
    () => ""
  );
  // Best-effort: the editor still works if any of these can't be loaded; it
  // just can't warn about clashes or offer the brand / editor-job pickers.
  const storesRead = Promise.all([
    getInvoices(),
    getBrands(),
    getContacts(),
    getEditorTransactions(),
    campaignRepository.getAll(),
  ]).catch(() => null);
  const data = await getInvoiceData();

  // The handle shown on the invoice header is the media kit's handle, so the
  // two never drift apart. Best-effort: falls back to the invoice default.
  const brandHandle = (await handleRead) || data.brandHandle;

  let takenInvoiceNumbers: string[] = [];
  let brandOptions: ReturnType<typeof buildInvoiceBrandOptions> = [];
  let editorJobOptions: ReturnType<typeof buildInvoiceEditorJobOptions> = [];
  // Raised from a deal: the whole invoice is built from what the deal stores.
  // A deal that already has one opens that instead, since a second invoice for
  // money owed once is worse than none. Best-effort like the rest: a deal that
  // can't be read falls back to a blank editor rather than an error page.
  let prefill: NewInvoice | undefined;
  let linkedCampaign: InvoiceLinkedCampaign | null = null;
  let receiptDeal: InvoiceReceiptDeal | null = null;
  let existingInvoiceId: string | null = null;
  let invoiceNumberSeed = data.invoiceNumberSeed;
  const stores = await storesRead;
  try {
    if (!stores) throw new Error("The invoice pickers couldn't be loaded");
    const [invoices, brands, contacts, editorTransactions, campaigns] = stores;
    takenInvoiceNumbers = invoices.map((invoice) => invoice.invoiceNo);
    brandOptions = buildInvoiceBrandOptions(brands, contacts);
    editorJobOptions = buildInvoiceEditorJobOptions(editorTransactions, { invoices });

    // Always counted from what exists rather than trusting the stored seed,
    // which only moves forward: a top number freed by renaming or deleting an
    // invoice is offered again instead of leaving a gap (see nextInvoiceNo).
    invoiceNumberSeed = nextInvoiceNo(reservedInvoiceNumbers(invoices, campaigns), invoiceNumberSeed);

    const deal = campaignId ? campaigns.find((entry) => entry.id === campaignId) : undefined;
    if (deal) {
      existingInvoiceId = resolveCampaignInvoice(deal, invoices)?.id ?? null;
      const brand = deal.brandId ? brands.find((entry) => entry.id === deal.brandId) : undefined;
      prefill = buildCampaignInvoice({
        campaign: deal,
        defaults: data,
        existing: invoices,
        campaigns,
        contactName: brand ? (primaryContactForBrand(brand, contacts)?.name ?? "") : "",
        today: todayISO(),
      });
      linkedCampaign = toInvoiceLinkedCampaign({ campaign: deal, renewalId: null });
      receiptDeal = invoiceReceiptDeal(deal);
      // The deal's editing job may already be billed on another invoice, and
      // the picker hides it for that reason. Prefilling it anyway would show a
      // link the form cannot offer and that saving would refuse.
      if (findEditorJobHolder(prefill.editorTransactionId, invoices)) {
        prefill = { ...prefill, editorTransactionId: null };
      }
    }
  } catch {
    // keep the fallbacks
  }
  // Outside the try: redirect works by throwing.
  if (existingInvoiceId) redirect(`/invoices/${existingInvoiceId}`);

  return (
    <AppShell>
      <InvoiceGenerator
        data={{ ...data, brandHandle, invoiceNumberSeed }}
        takenInvoiceNumbers={takenInvoiceNumbers}
        brandOptions={brandOptions}
        editorJobOptions={editorJobOptions}
        prefill={prefill}
        campaignId={prefill ? campaignId : undefined}
        linkedCampaign={linkedCampaign}
        receiptDeal={receiptDeal}
        initialBrandId={brandId}
        initialCampaignName={campaign}
        clientNamePlaceholder={client}
      />
    </AppShell>
  );
}

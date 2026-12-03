"use client";

import { useCallback, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createInvoice as createInvoiceAction,
  saveInvoiceDefaults,
  updateInvoice as updateInvoiceAction,
} from "@/app/invoices/actions";
import { UnsavedChangesGuard } from "@/components/common/UnsavedChangesGuard";
import { deliverPdf } from "@/components/common/deliver-pdf";
import { useSaveShortcut } from "@/hooks/use-save-shortcut";
import {
  buildInvoiceNumber,
  formStateToInvoiceInput,
  invoiceDefaultsToFormState,
  invoiceRecordToFormState,
  isValidPanNumber,
  todayISO,
  toInvoiceDefaults,
  validateInvoiceInput,
  type InvoiceBrandOption,
  type InvoiceDealOption,
  type InvoiceEditorJobOption,
  type InvoiceLineItem,
  type InvoiceLinkedCampaign,
} from "@/lib/invoice";
import type { InvoiceReceiptDeal } from "@/lib/expenses";
import { fetchInvoicePdf } from "@/lib/invoicePrint";
import type { InvoiceData } from "@/repositories/invoice";
import type { Invoice, NewInvoice } from "@/repositories/invoices";
import { InvoiceControls } from "./InvoiceControls";
import { InvoicePreview } from "./InvoicePreview";
import type { InvoiceFormState } from "./types";
import styles from "./invoice.module.css";

function buildInitialState(
  data: InvoiceData,
  invoice: Invoice | undefined,
  prefill: NewInvoice | undefined,
  brandOptions: InvoiceBrandOption[],
  initialBrandId?: string,
  initialCampaignName?: string
): InvoiceFormState {
  if (invoice) return invoiceRecordToFormState(invoice);
  // Raised from a deal ("Create invoice" on a campaign): every field is
  // already answered, so the loose deep-link params below have nothing to add.
  if (prefill) {
    return { ...invoiceRecordToFormState(prefill), clientName: "" };
  }
  const base = invoiceDefaultsToFormState(data);
  const brand = initialBrandId ? brandOptions.find((option) => option.id === initialBrandId) : undefined;
  return {
    ...base,
    ...(initialCampaignName ? { campaignName: initialCampaignName } : {}),
    ...(brand ? { brandId: brand.id } : {}),
  };
}

// What Save would write, as one string, so "unsaved" is a plain comparison.
// The projection drops line-item ids, so a line added and removed again reads
// as no change.
function formSnapshot(state: InvoiceFormState): string {
  return JSON.stringify(formStateToInvoiceInput(state));
}

interface InvoiceGeneratorProps {
  data: InvoiceData;
  invoice?: Invoice;
  /** An unsaved invoice built from a stored record, to open the editor on. */
  prefill?: NewInvoice;
  /** The deal `prefill` was built from, so saving links the two. */
  campaignId?: string;
  /** The campaign (or renewal) this invoice bills, when it is linked to one. */
  linkedCampaign?: InvoiceLinkedCampaign | null;
  /** The deal whose receipts for what its brand pays back go at the end of the PDF; null when it bills none. */
  receiptDeal?: InvoiceReceiptDeal | null;
  /** The TDS rate the linked deal or renewal expects, for a payment recorded from here. */
  ownerTdsRate?: number | null;
  /** Deals a standalone invoice could bill, asked about before its first payment. */
  dealOptions?: InvoiceDealOption[];
  takenInvoiceNumbers?: string[];
  brandOptions?: InvoiceBrandOption[];
  editorJobOptions?: InvoiceEditorJobOption[];
  initialBrandId?: string;
  initialCampaignName?: string;
  clientNamePlaceholder?: string;
}

export function InvoiceGenerator({
  data,
  invoice,
  prefill,
  campaignId,
  linkedCampaign = null,
  receiptDeal = null,
  ownerTdsRate = null,
  dealOptions = [],
  takenInvoiceNumbers = [],
  brandOptions = [],
  editorJobOptions = [],
  initialBrandId,
  initialCampaignName,
  clientNamePlaceholder,
}: InvoiceGeneratorProps) {
  const router = useRouter();
  // A linked invoice is settled by its deal's or renewal's payments, a
  // standalone one by its own.
  const ownerSettlement = invoice?.owner ? invoice.settlement : null;
  const standalone =
    invoice && !invoice.owner
      ? {
          invoiceId: invoice.id,
          settlement: invoice.settlement,
          invoice,
          label: `Invoice ${buildInvoiceNumber(invoice.invoiceNo)}`,
          dealOptions,
        }
      : null;
  const [state, setState] = useState<InvoiceFormState>(() =>
    buildInitialState(data, invoice, prefill, brandOptions, initialBrandId, initialCampaignName)
  );
  // The form as last loaded or saved, to tell whether leaving would lose work.
  const [savedSnapshot, setSavedSnapshot] = useState(() => formSnapshot(state));
  const currentSnapshot = useMemo(() => formSnapshot(state), [state]);
  const hasUnsavedChanges = currentSnapshot !== savedSnapshot;
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [isSaving, startSaveTransition] = useTransition();
  const [isPreparingPdf, startPdfTransition] = useTransition();
  const [hasAttemptedSave, setHasAttemptedSave] = useState(false);
  const amountReceived = invoice ? invoice.settlement.settled : 0;

  const toastTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Only ever called from client-triggered handlers (add line, apply
  // preset, reset), never during the initial render, so a plain
  // incrementing counter is safe and can't collide with the "initial-*"
  // ids used for the first render's items.
  const nextItemId = useRef(0);
  const makeItemId = useCallback(() => `item-${nextItemId.current++}`, []);
  const withFreshIds = useCallback(
    (items: InvoiceData["defaultItems"]): InvoiceLineItem[] =>
      items.map((item) => ({ ...item, id: makeItemId() })),
    [makeItemId]
  );

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimeout.current) clearTimeout(toastTimeout.current);
    toastTimeout.current = setTimeout(() => setToastMsg(null), 1800);
  }, []);

  const setField = useCallback(
    <K extends keyof InvoiceFormState>(field: K, value: InvoiceFormState[K]) => {
      setState((prev) => ({ ...prev, [field]: value }));
    },
    []
  );

  // Link the invoice to the CRM brand without filling the editable billing name.
  const selectBrand = useCallback(
    (brandId: string | null) => {
      setState((prev) => ({ ...prev, brandId }));
    },
    []
  );

  const selectEditorJob = useCallback((editorTransactionId: string | null) => {
    setState((prev) => ({ ...prev, editorTransactionId }));
  }, []);

  const updateItem = useCallback(
    (id: string, field: "desc" | "sub" | "qty" | "price", value: string) => {
      setState((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.id === id
            ? {
                ...item,
                [field]: field === "qty" || field === "price" ? Number(value) : value,
              }
            : item
        ),
      }));
    },
    []
  );

  const removeItem = useCallback((id: string) => {
    setState((prev) =>
      prev.items.length > 1
        ? { ...prev, items: prev.items.filter((item) => item.id !== id) }
        : prev
    );
  }, []);

  const addItem = useCallback(() => {
    setState((prev) => ({
      ...prev,
      items: [...prev.items, { id: makeItemId(), desc: "", sub: "", qty: 1, price: 0 }],
    }));
  }, [makeItemId]);

  const applyPreset = useCallback(
    (presetId: string) => {
      const preset = data.presets.find((p) => p.id === presetId);
      if (!preset) return;
      const itemsWithoutSub = preset.items.map((item) => ({ ...item, sub: "" }));
      setState((prev) => ({ ...prev, items: withFreshIds(itemsWithoutSub) }));
    },
    [data.presets, withFreshIds]
  );

  const reset = useCallback(() => {
    setState((prev) => ({
      ...prev,
      items: withFreshIds(data.defaultItems),
      brandId: null,
      editorTransactionId: null,
      clientName: "",
      clientContactName: "",
      clientEmail: "",
      clientAddress: "",
      clientPanNumber: "",
      clientGstNumber: "",
      date: todayISO(),
      due: todayISO(data.dueInDays),
    }));
    showToast("Fields reset");
  }, [data.defaultItems, data.dueInDays, showToast, withFreshIds]);

  // Persists the invoice without touching the print dialog: "Save" and
  // "Download PDF" are separate actions. For a brand-new invoice the current
  // form is also carried forward as the defaults for the next one (invoice
  // number, campaign name, payee details, line items, …), then the URL swaps
  // to the saved record so a second Save updates it rather than duplicating.
  const save = useCallback(() => {
    setHasAttemptedSave(true);
    if (!isValidPanNumber(state.clientPanNumber) || !isValidPanNumber(state.panNumber)) {
      showToast("Enter a valid 10-character PAN before saving");
      return;
    }
    const input = formStateToInvoiceInput(state);
    const validationError = validateInvoiceInput(input);
    if (validationError) {
      showToast(validationError);
      return;
    }

    startSaveTransition(async () => {
      if (invoice) {
        const result = await updateInvoiceAction({ id: invoice.id, ...input });
        if (result.success) setSavedSnapshot(formSnapshot(state));
        showToast(result.success ? "Invoice saved" : result.error);
        return;
      }
      const result = await createInvoiceAction(input, campaignId);
      if (!result.success) {
        showToast(result.error);
        return;
      }
      // The record exists from here on: nothing is lost if the tab closes
      // while the defaults save or the URL swaps.
      setSavedSnapshot(formSnapshot(state));
      await saveInvoiceDefaults(toInvoiceDefaults(state, data));
      showToast("Invoice saved");
      router.replace(`/invoices/${result.id}`);
    });
  }, [state, data, invoice, campaignId, router, showToast]);

  // Held back mid-save, as the Save button is: a second create while the
  // first is in flight would make a duplicate invoice.
  useSaveShortcut(() => {
    if (!isSaving) save();
  });

  // Makes the invoice PDF as the server draws it (see lib/printPdf.ts), so
  // the file is the same from a phone as from a computer, then downloads it
  // or, on a phone, offers to share it (deliverPdf). Independent of Save: the
  // record isn't touched. Should the server fail, the browser's print dialog
  // still makes one (invoice.module.css prints only the A4 sheets), if with
  // whatever margins the device adds, and without the deal's receipts.
  const receiptCampaignId = receiptDeal?.campaignId ?? null;
  const download = useCallback(() => {
    startPdfTransition(async () => {
      try {
        deliverPdf(await fetchInvoicePdf({ state, amountReceived, campaignId: receiptCampaignId }));
      } catch (error) {
        console.error("Invoice PDF failed", error);
        showToast("Couldn't create the PDF, opening print instead");
        window.print();
      }
    });
  }, [state, amountReceived, receiptCampaignId, showToast]);

  const setQrImage = useCallback((dataUrl: string | null) => {
    setState((prev) => ({ ...prev, qrImage: dataUrl }));
  }, []);

  const setStampImage = useCallback((dataUrl: string | null) => {
    setState((prev) => ({ ...prev, stampImage: dataUrl }));
  }, []);

  const actions = useMemo(
    () => ({
      setField,
      selectBrand,
      selectEditorJob,
      updateItem,
      removeItem,
      addItem,
      applyPreset,
      reset,
      save,
      download,
      setQrImage,
      setStampImage,
    }),
    [
      setField,
      selectBrand,
      selectEditorJob,
      updateItem,
      removeItem,
      addItem,
      applyPreset,
      reset,
      save,
      download,
      setQrImage,
      setStampImage,
    ]
  );

  return (
    <div className={styles.app}>
      <InvoiceControls
        state={state}
        actions={actions}
        clientNamePlaceholder={prefill?.client.name || clientNamePlaceholder}
        brandHandle={data.brandHandle}
        presets={data.presets}
        billedToPlaceholder={data.billedToPlaceholder}
        takenInvoiceNumbers={takenInvoiceNumbers}
        brandOptions={brandOptions}
        editorJobOptions={editorJobOptions}
        isSaving={isSaving}
        isPreparingPdf={isPreparingPdf}
        hasAttemptedSave={hasAttemptedSave}
        isExisting={invoice != null}
        linkedCampaign={linkedCampaign}
        receiptCount={receiptDeal?.receipts.length ?? 0}
        ownerSettlement={ownerSettlement}
        ownerTdsRate={ownerTdsRate}
        standalone={standalone}
        onImageUploadError={showToast}
      />

      <main className={styles.stage}>
        <div className={styles.stageInner}>
          <InvoicePreview state={state} amountReceived={amountReceived} />
        </div>
      </main>

      <div className={`${styles.toast} ${toastMsg ? styles.toastShow : ""}`}>{toastMsg}</div>

      <UnsavedChangesGuard when={hasUnsavedChanges} />
    </div>
  );
}

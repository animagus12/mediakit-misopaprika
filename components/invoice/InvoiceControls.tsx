"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  buildInvoiceNumber,
  formatInvoiceStatus,
  formatMoney,
  INVOICE_STATUS_OPTIONS,
  isValidPanNumber,
  isInvoiceNoTaken,
  type InvoiceBrandOption,
  type InvoiceEditorJobOption,
  type InvoiceLinkedCampaign,
} from "@/lib/invoice";
import { PaymentHistory } from "@/components/payments/PaymentHistory";
import type { InvoiceContact, InvoicePaymentMode, InvoicePreset } from "@/repositories/invoice";
import type { InvoiceStatus } from "@/repositories/invoices";
import type { Settlement } from "@/repositories/payments";
import { InvoiceImageUploadField } from "./InvoiceImageUploadField";
import { InvoiceLineItemEditor } from "./InvoiceLineItemEditor";
import { StandaloneInvoicePayments } from "./StandaloneInvoicePayments";
import type { InvoiceFormActions, InvoiceFormState } from "./types";
import styles from "./invoice.module.css";

// shadcn <Select> can't carry an empty-string item value, so "not linked" needs a sentinel.
const NO_LINK = "__none__";

interface InvoiceControlsProps {
  state: InvoiceFormState;
  actions: InvoiceFormActions;
  clientNamePlaceholder?: string;
  brandHandle: string;
  presets: InvoicePreset[];
  billedToPlaceholder: InvoiceContact;
  takenInvoiceNumbers: string[];
  brandOptions: InvoiceBrandOption[];
  editorJobOptions: InvoiceEditorJobOption[];
  isSaving: boolean;
  isPreparingPdf: boolean;
  hasAttemptedSave: boolean;
  isExisting: boolean;
  /** The campaign (or renewal) this invoice bills, or null for a one-off. */
  linkedCampaign: InvoiceLinkedCampaign | null;
  /** How many receipts for what the deal's brand pays back the PDF ends with. */
  receiptCount: number;
  /**
   * The payments of the deal or renewal a linked invoice bills. Whether the
   * invoice is paid follows them, so the editor shows them in place of a
   * "Paid" status and an advance.
   */
  ownerSettlement: Settlement | null;
  /** The owner's expected TDS rate, for recording a payment from here. */
  ownerTdsRate: number | null;
  /** A saved invoice that bills no deal: its own payments. Null for a linked or unsaved one. */
  standalone: ComponentProps<typeof StandaloneInvoicePayments> | null;
  onImageUploadError: (message: string) => void;
}

export function InvoiceControls({
  state,
  actions,
  clientNamePlaceholder,
  brandHandle,
  presets,
  billedToPlaceholder,
  takenInvoiceNumbers,
  brandOptions,
  editorJobOptions,
  isSaving,
  isPreparingPdf,
  hasAttemptedSave,
  isExisting,
  linkedCampaign,
  receiptCount,
  ownerSettlement,
  ownerTdsRate,
  standalone,
  onImageUploadError,
}: InvoiceControlsProps) {
  // An invoice is paid by its payments, never by hand. A "Paid" it already
  // reads stays selectable so the select can show it.
  const statusOptions = INVOICE_STATUS_OPTIONS.filter((option) => option !== "paid" || state.status === "paid");
  const numberClash = isInvoiceNoTaken(state.invoiceNo, takenInvoiceNumbers);
  const clientPanInvalid = !isValidPanNumber(state.clientPanNumber);
  const payeePanInvalid = !isValidPanNumber(state.panNumber);
  const linkedBrand = state.brandId ? brandOptions.find((option) => option.id === state.brandId) : undefined;
  // A linked invoice bills its campaign's brand (see withLinkedBrand), so the
  // picker can't disagree with it. A campaign with no brand leaves it free.
  const brandLocked = Boolean(linkedCampaign?.brandId);
  const editorJobLabel = (job: InvoiceEditorJobOption) =>
    `${job.video || "Untitled"}: ${job.editor || "?"}${job.amount != null ? ` · ${formatMoney(job.amount)}` : ""}`;

  return (
    <aside className={styles.panel}>
      <Link
        href="/invoices"
        className="mb-4 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-3.5" />
        All invoices
      </Link>

      <div className={styles.brandbar}>
        <h1>INVOICE</h1>
        <span>{brandHandle}</span>
      </div>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Invoice</legend>
        <Label className={styles.fieldLabel} htmlFor="invoiceNo">
          Number
        </Label>
        <Input
          id="invoiceNo"
          inputMode="numeric"
          required
          aria-invalid={hasAttemptedSave && !state.invoiceNo.trim()}
          value={state.invoiceNo}
          onChange={(e) => actions.setField("invoiceNo", e.target.value)}
        />
        {hasAttemptedSave && !state.invoiceNo.trim() && (
          <p className="mt-1 text-[11px] text-destructive" role="alert">
            Enter an invoice number.
          </p>
        )}
        {numberClash && (
          <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
            {buildInvoiceNumber(state.invoiceNo)} is already used by another invoice.
          </p>
        )}

        <Label className={styles.fieldLabel} htmlFor="invoiceStatus">
          Status
        </Label>
        <Select
          value={state.status}
          onValueChange={(value) => actions.setField("status", value as InvoiceStatus)}
        >
          <SelectTrigger id="invoiceStatus" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {statusOptions.map((option) => (
              <SelectItem key={option} value={option}>
                {formatInvoiceStatus(option)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {linkedCampaign && (
          <p className="mt-2 text-[11px] text-muted-foreground">
            {linkedCampaign.renewal ? "Bills a usage renewal on " : "Linked to campaign "}
            <span className="font-medium text-foreground">{linkedCampaign.label}</span>
          </p>
        )}

        {receiptCount > 0 && (
          <p className="mt-1 text-[11px] text-muted-foreground">
            The PDF ends with {receiptCount === 1 ? "the receipt" : `${receiptCount} receipts`} for what the brand pays
            back.
          </p>
        )}

        {ownerSettlement && linkedCampaign && (
          <div className="mt-3 space-y-2 rounded-lg border border-border p-3">
            <p className="text-xs font-medium">Payments are recorded on the {linkedCampaign.renewal ? "renewal" : "deal"}</p>
            <p className="text-[11px] text-muted-foreground">
              This invoice reads Paid once they cover what is owed.
            </p>
            <PaymentHistory
              settlement={ownerSettlement}
              targetLabel={linkedCampaign.label}
              expectedTdsRate={ownerTdsRate}
              compact
            />
          </div>
        )}

        {standalone && <StandaloneInvoicePayments {...standalone} />}

        <Label className={styles.fieldLabel} htmlFor="campaignName">
          Campaign
        </Label>
        <Input
          id="campaignName"
          placeholder="e.g. Diwali Reel collab"
          value={state.campaignName}
          onChange={(e) => actions.setField("campaignName", e.target.value)}
        />

        <div className={`${styles.row} ${styles.rowTight} ${styles.rowDates}`}>
          <div>
            <Label className={styles.fieldLabel} htmlFor="invoiceDate">
              Date
            </Label>
            <Input
              id="invoiceDate"
              type="date"
              value={state.date}
              onChange={(e) => actions.setField("date", e.target.value)}
            />
          </div>
          <div>
            <Label className={styles.fieldLabel} htmlFor="invoiceDue">
              Due
            </Label>
            <Input
              id="invoiceDue"
              type="date"
              value={state.due}
              onChange={(e) => actions.setField("due", e.target.value)}
            />
          </div>
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Billing details</legend>

        {brandOptions.length > 0 && (
          <>
            <Label className={styles.fieldLabel} htmlFor="brandLink">
              Link to brand
            </Label>
            <Select
              value={state.brandId ?? NO_LINK}
              onValueChange={(value) => actions.selectBrand(value === NO_LINK ? null : value)}
              disabled={brandLocked}
            >
              <SelectTrigger id="brandLink" className="w-full">
                <SelectValue placeholder="No brand (one-off)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_LINK}>No brand (one-off)</SelectItem>
                {brandOptions.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {brandLocked ? (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Set by the linked campaign. Change it on the campaign.
              </p>
            ) : (
              state.brandId &&
              !linkedBrand && (
                <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                  Linked brand no longer exists: pick another or set it to one-off.
                </p>
              )
            )}
          </>
        )}

        <Label className={styles.fieldLabel} htmlFor="clientContactName">
          Name (optional)
        </Label>
        <Input
          id="clientContactName"
          placeholder="Contact person"
          value={state.clientContactName}
          onChange={(e) => actions.setField("clientContactName", e.target.value)}
        />
        <Label className={styles.fieldLabel} htmlFor="clientName">
          Brand
        </Label>
        <Input
          id="clientName"
          placeholder={linkedBrand?.name || clientNamePlaceholder || billedToPlaceholder.name}
          value={state.clientName}
          onChange={(e) => actions.setField("clientName", e.target.value)}
        />
        <Label className={styles.fieldLabel} htmlFor="clientEmail">
          Email
        </Label>
        <Input
          id="clientEmail"
          placeholder={billedToPlaceholder.email}
          value={state.clientEmail}
          onChange={(e) => actions.setField("clientEmail", e.target.value)}
        />
        <Label className={styles.fieldLabel} htmlFor="clientAddress">
          Address
        </Label>
        <Textarea
          id="clientAddress"
          value={state.clientAddress}
          onChange={(e) => actions.setField("clientAddress", e.target.value)}
        />
        <Label className={styles.fieldLabel} htmlFor="clientPanNumber">
          PAN number
        </Label>
        <Input
          id="clientPanNumber"
          placeholder="ABCDE1234F"
          maxLength={10}
          aria-invalid={clientPanInvalid}
          value={state.clientPanNumber}
          onChange={(e) => actions.setField("clientPanNumber", e.target.value)}
        />
        {clientPanInvalid && (
          <p className="mt-1 text-[11px] text-destructive" role="alert">
            Enter a valid 10-character PAN (for example, ABCDE1234F).
          </p>
        )}
        <Label className={styles.fieldLabel} htmlFor="clientGstNumber">
          GST number
        </Label>
        <Input
          id="clientGstNumber"
          value={state.clientGstNumber}
          onChange={(e) => actions.setField("clientGstNumber", e.target.value)}
        />
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Deliverables</legend>
        <Label className={styles.fieldLabel} htmlFor="preset">
          Quick fill
        </Label>
        <Select onValueChange={(value) => actions.applyPreset(value)}>
          <SelectTrigger id="preset" className="w-full">
            <SelectValue placeholder="Choose a package…" />
          </SelectTrigger>
          <SelectContent>
            {presets.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {preset.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {state.items.map((item, index) => (
          <InvoiceLineItemEditor
            key={item.id}
            item={item}
            index={index}
            canRemove={state.items.length > 1}
            showValidationErrors={hasAttemptedSave}
            onChange={actions.updateItem}
            onRemove={actions.removeItem}
          />
        ))}

        <Button type="button" variant="outline" className="mt-2.5 w-full" onClick={actions.addItem}>
          + Add line
        </Button>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Money</legend>
        {/* Money received is recorded under Payments (above), never typed
            here: an advance field would be a second record of the same rupees. */}
        <div className={styles.toggle}>
          <Checkbox
            id="barterOn"
            checked={state.barterOn}
            onCheckedChange={(checked) => actions.setField("barterOn", checked === true)}
          />
          <Label htmlFor="barterOn" className={styles.toggleLabel}>
            Show barter component
          </Label>
        </div>

        {state.barterOn && (
          <div className={`${styles.row} ${styles.rowTight}`}>
            <div>
              <Label className={styles.fieldLabel} htmlFor="barterVal">
                Barter value (₹)
              </Label>
              <Input
                id="barterVal"
                type="number"
                min={0}
                step={1}
                aria-invalid={hasAttemptedSave && (!Number.isFinite(state.barterVal) || state.barterVal < 0)}
                value={state.barterVal}
                onChange={(e) => actions.setField("barterVal", Number(e.target.value))}
              />
            </div>
            <div>
              <Label className={styles.fieldLabel} htmlFor="barterStatus">
                Status
              </Label>
              <Input
                id="barterStatus"
                value={state.barterStatus}
                onChange={(e) => actions.setField("barterStatus", e.target.value)}
              />
            </div>
          </div>
        )}

        {editorJobOptions.length > 0 && (
          <>
            <Label className={styles.fieldLabel} htmlFor="editorJob">
              Editor job (for margin)
            </Label>
            <Select
              value={state.editorTransactionId ?? NO_LINK}
              onValueChange={(value) => actions.selectEditorJob(value === NO_LINK ? null : value)}
            >
              <SelectTrigger id="editorJob" className="w-full">
                <SelectValue placeholder="Not linked" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_LINK}>Not linked</SelectItem>
                {editorJobOptions.map((job) => (
                  <SelectItem key={job.id} value={job.id}>
                    {editorJobLabel(job)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {state.editorTransactionId && !editorJobOptions.some((job) => job.id === state.editorTransactionId) && (
              <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                Linked editor job no longer exists.
              </p>
            )}
          </>
        )}
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Branding</legend>
        {state.paymentMode !== "bank" && (
          <InvoiceImageUploadField
            label="UPI QR code"
            value={state.qrImage}
            onChange={actions.setQrImage}
            onError={onImageUploadError}
          />
        )}
        <div className="mt-2.5">
          <InvoiceImageUploadField
            label="Stamp / seal"
            value={state.stampImage}
            onChange={actions.setStampImage}
            onError={onImageUploadError}
          />
        </div>
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Payee details</legend>
        <Label className={styles.fieldLabel} htmlFor="payName">
          Name
        </Label>
        <Input
          id="payName"
          value={state.payName}
          onChange={(e) => actions.setField("payName", e.target.value)}
        />
        <Label className={styles.fieldLabel} htmlFor="payEmail">
          Email
        </Label>
        <Input
          id="payEmail"
          value={state.payEmail}
          onChange={(e) => actions.setField("payEmail", e.target.value)}
        />
        <Label className={styles.fieldLabel} htmlFor="panNumber">
          PAN number
        </Label>
        <Input
          id="panNumber"
          placeholder="ABCDE1234F"
          maxLength={10}
          aria-invalid={payeePanInvalid}
          value={state.panNumber}
          onChange={(e) => actions.setField("panNumber", e.target.value)}
        />
        {payeePanInvalid && (
          <p className="mt-1 text-[11px] text-destructive" role="alert">
            Enter a valid 10-character PAN (for example, ABCDE1234F).
          </p>
        )}

        <Label className={styles.fieldLabel} htmlFor="address">
          Address
        </Label>
        <Textarea
          id="address"
          value={state.address}
          onChange={(e) => actions.setField("address", e.target.value)}
        />

        <div className={styles.toggle}>
          <Checkbox
            id="showInstagram"
            checked={state.showInstagram}
            onCheckedChange={(checked) => actions.setField("showInstagram", checked === true)}
          />
          <Label htmlFor="showInstagram" className={styles.toggleLabel}>
            Show Instagram handle on invoice
          </Label>
        </div>
        {state.showInstagram && (
          <>
            <Label className={styles.fieldLabel} htmlFor="instagramHandle">
              Instagram handle
            </Label>
            <Input
              id="instagramHandle"
              value={state.instagramHandle}
              onChange={(e) => actions.setField("instagramHandle", e.target.value)}
            />
          </>
        )}

        <div className={styles.toggle}>
          <Checkbox
            id="showYouTube"
            checked={state.showYouTube}
            onCheckedChange={(checked) => actions.setField("showYouTube", checked === true)}
          />
          <Label htmlFor="showYouTube" className={styles.toggleLabel}>
            Show YouTube handle on invoice
          </Label>
        </div>
        {state.showYouTube && (
          <>
            <Label className={styles.fieldLabel} htmlFor="youtubeHandle">
              YouTube handle
            </Label>
            <Input
              id="youtubeHandle"
              value={state.youtubeHandle}
              onChange={(e) => actions.setField("youtubeHandle", e.target.value)}
            />
          </>
        )}
      </fieldset>

      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>Payment details</legend>
        <Label className={styles.fieldLabel} htmlFor="paymentMode">
          Payment method shown
        </Label>
        <Select
          value={state.paymentMode}
          onValueChange={(value) => actions.setField("paymentMode", value as InvoicePaymentMode)}
        >
          <SelectTrigger id="paymentMode" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="upi">UPI ID + QR</SelectItem>
            <SelectItem value="bank">Bank details</SelectItem>
            <SelectItem value="both">Both</SelectItem>
          </SelectContent>
        </Select>

        {state.paymentMode !== "bank" && (
          <>
            <Label className={styles.fieldLabel} htmlFor="upi">
              UPI ID
            </Label>
            <Input
              id="upi"
              value={state.upi}
              onChange={(e) => actions.setField("upi", e.target.value)}
            />
          </>
        )}

        {state.paymentMode !== "upi" && (
          <>
            <Label className={styles.fieldLabel} htmlFor="bankAccountName">
              Account holder name
            </Label>
            <Input
              id="bankAccountName"
              value={state.bankAccountName}
              onChange={(e) => actions.setField("bankAccountName", e.target.value)}
            />
            <Label className={styles.fieldLabel} htmlFor="bankAccountNumber">
              Account number
            </Label>
            <Input
              id="bankAccountNumber"
              value={state.bankAccountNumber}
              onChange={(e) => actions.setField("bankAccountNumber", e.target.value)}
            />
            <div className={`${styles.row} ${styles.rowTight}`}>
              <div>
                <Label className={styles.fieldLabel} htmlFor="bankIfsc">
                  IFSC code
                </Label>
                <Input
                  id="bankIfsc"
                  value={state.bankIfsc}
                  onChange={(e) => actions.setField("bankIfsc", e.target.value)}
                />
              </div>
              <div>
                <Label className={styles.fieldLabel} htmlFor="bankName">
                  Bank & branch
                </Label>
                <Input
                  id="bankName"
                  value={state.bankName}
                  onChange={(e) => actions.setField("bankName", e.target.value)}
                />
              </div>
            </div>
          </>
        )}
        <Label className={styles.fieldLabel} htmlFor="gstNote">
          Footer note
        </Label>
        <Input
          id="gstNote"
          value={state.gstNote}
          onChange={(e) => actions.setField("gstNote", e.target.value)}
        />
        <Label className={styles.fieldLabel} htmlFor="closing">
          Closing line
        </Label>
        <Input
          id="closing"
          value={state.closing}
          onChange={(e) => actions.setField("closing", e.target.value)}
        />
      </fieldset>

      <div className={styles.actionBar}>
        <Button
          type="button"
          className="w-full"
          onClick={actions.save}
          disabled={isSaving}
          aria-keyshortcuts="Control+S Meta+S"
        >
          {isSaving ? "Saving…" : isExisting ? "Save changes" : "Save invoice"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          onClick={actions.download}
          disabled={isPreparingPdf}
        >
          {isPreparingPdf ? "Preparing PDF…" : "Download PDF"}
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={actions.reset}>
          Reset fields
        </Button>
      </div>
    </aside>
  );
}

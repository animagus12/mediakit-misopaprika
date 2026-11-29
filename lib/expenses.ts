// The money that went out, as every reader sees it. Pure and client-safe.
//
// Two sources and never a copy of either: expenses recorded on the Payments
// page, and the editor workspace's transactions, which already say what each
// edit cost, whether it is paid, when, by whom and how. An editor payment is
// read from the workspace wherever outgoing money is shown, so recording it
// once there is enough, and changing it there moves every figure here.
//
// Expenses and editing jobs are tied to deals by id only. A deal's name, and
// whether it still exists, are looked up on every read.
//
// An expense the deal's brand pays back is read here twice over: the money
// leaving (outflowRows) and, once it is repaid, the money coming back
// (reimbursementRows). It is no cost of the deal, so a deal's costs and the
// margin series leave it out.

import { campaignLabel, toIsoDate } from "@/lib/campaigns";
import { isDayKey } from "@/lib/day";
import { isPaidEditorStatus } from "@/lib/editorTransactions";
import { financialYearStart } from "@/lib/financialYear";
import { holdsEditorJob } from "@/lib/invoice";
import { roundMoney, sumMoney } from "@/lib/money";
import { EARLIEST_PAYMENT_DAY, MAX_PAYMENT_GROSS, UUID_V4 } from "@/lib/payments";
import {
  PAYERS,
  isPartner,
  isPartnerSettlement,
  isPayer,
  isPaymentMethod,
  toPartnerSettlement,
  toPayer,
  toPaymentMethod,
  type PartnerSettlement,
  type Payer,
  type PaymentMethod,
} from "@/lib/payers";
import type { Campaign } from "@/repositories/campaigns";
import type { EditorTransactionRecord } from "@/repositories/editorTransactions";
import {
  EXPENSE_DESCRIPTION_MAX,
  EXPENSE_NOTE_MAX,
  expenseCategoryLabel,
  isExpenseCategory,
  isReimbursementOwed,
  toReceiptUrl,
  type DealCosts,
  type DealEditingCost,
  type ExpenseCategory,
  type ExpenseInput,
  type ExpenseRecord,
  type ExpenseReimbursement,
} from "@/repositories/expenses";
import type { InvoiceRecord } from "@/repositories/invoices";

// --- Validation -------------------------------------------------------------------

/** Server only: a new expense's id must be the form's UUID, which is what makes a double tap save once. */
export function validateNewExpenseId(id: string): string | null {
  return UUID_V4.test(id) ? null : "This expense's id isn't valid. Reopen the form and try again.";
}

function isRoundedAmount(value: number): boolean {
  return Number.isFinite(value) && roundMoney(value) === value;
}

/**
 * The first thing wrong with an expense, as a sentence to show beside the
 * form, or null when it can be saved. Shared by the form and the server, so
 * both refuse the same things in the same order.
 */
export function validateExpense(input: ExpenseInput, today: string): string | null {
  if (!isDayKey(input.date)) return "Pick the day the money went out";
  if (input.date > today) return "An expense can't be dated in the future";
  if (input.date < EARLIEST_PAYMENT_DAY) return "That date is too early";
  if (!isRoundedAmount(input.amount) || input.amount <= 0 || input.amount > MAX_PAYMENT_GROSS) {
    return "Enter the amount spent, up to two decimals";
  }
  if (typeof input.description !== "string" || !input.description.trim()) return "Say what it was";
  if (input.description.trim().length > EXPENSE_DESCRIPTION_MAX) {
    return `Keep the description to ${EXPENSE_DESCRIPTION_MAX} characters`;
  }
  if (!isExpenseCategory(input.category)) return "Pick a category";
  if (!isPayer(input.paidBy)) return "Choose whose account it came out of";
  if (input.settlement !== null && !isPartnerSettlement(input.settlement)) return "Choose how it is settled";
  if (input.method !== null && !isPaymentMethod(input.method)) return "Choose a payment method from the list";
  if (input.campaignId !== null && (typeof input.campaignId !== "string" || !input.campaignId.trim())) {
    return "Pick the deal it was for, or no deal";
  }
  const reimbursement = input.reimbursement;
  if (reimbursement !== null) {
    if (typeof reimbursement !== "object" || typeof reimbursement.receivedOn !== "string") {
      return "Say whether the brand pays it back";
    }
    if (input.campaignId === null) return "Pick the deal whose brand pays it back";
    const { receivedOn } = reimbursement;
    if (receivedOn !== "") {
      if (!isDayKey(receivedOn)) return "Pick the day it was paid back, or leave it blank";
      if (receivedOn > today) return "It can't be paid back in the future";
      if (receivedOn < input.date) return "It can't be paid back before the day it was bought";
    }
  }
  if (input.receiptUrl !== null && toReceiptUrl(input.receiptUrl) === null) {
    return "That receipt didn't upload properly. Upload it again.";
  }
  if (typeof input.note !== "string" || input.note.length > EXPENSE_NOTE_MAX) {
    return `Keep the note to ${EXPENSE_NOTE_MAX} characters`;
  }
  return null;
}

/**
 * What a new expense's form starts from: whose account and which method the
 * last one recorded used, so the second purchase of a shopping trip is a
 * description and an amount away.
 */
export function lastExpenseDefaults(expenses: ExpenseRecord[]): { paidBy: Payer; method: PaymentMethod | null } {
  const last = [...expenses].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  return { paidBy: last?.paidBy ?? "business", method: last?.method ?? null };
}

// --- Deals ------------------------------------------------------------------------

/** "Blinkit · Rakhi Cookies": how a list of money names the deal a row was for. */
export function dealName(campaign: Pick<Campaign, "brand" | "campaign">): string {
  return [campaign.brand.trim(), campaign.campaign.trim()].filter(Boolean).join(" · ") || campaignLabel("", "");
}

export const DELETED_DEAL_LABEL = "A deleted deal";

/** One deal an expense can be recorded against, for the form's picker. */
export interface ExpenseDealOption {
  id: string;
  label: string;
}

/** Every deal, newest first: props are bought for called-off deals too. */
export function buildExpenseDealOptions(
  campaigns: Pick<Campaign, "id" | "brand" | "campaign" | "date">[]
): ExpenseDealOption[] {
  return [...campaigns]
    .sort((a, b) => toIsoDate(b.date).localeCompare(toIsoDate(a.date)))
    .map((campaign) => ({ id: campaign.id, label: dealName(campaign) }));
}

/**
 * The editing job a deal is costed with: the one linked on the deal itself,
 * else the one its invoice bills against for its margin. Both links already
 * exist for their own reasons, so a deal is costed without asking again.
 */
function dealEditingJobId(
  campaign: Pick<Campaign, "editorTransactionId" | "invoiceId">,
  invoices: ReadonlyMap<string, Pick<InvoiceRecord, "status" | "editorTransactionId">>
): string | null {
  if (campaign.editorTransactionId) return campaign.editorTransactionId;
  const invoice = campaign.invoiceId ? invoices.get(campaign.invoiceId) : undefined;
  return invoice && holdsEditorJob(invoice) ? invoice.editorTransactionId : null;
}

/** Which deal each editing job is costed to, keyed by transaction id. The first deal wins. */
function editingJobDeals(
  campaigns: Campaign[],
  invoices: ReadonlyMap<string, Pick<InvoiceRecord, "status" | "editorTransactionId">>
): Map<string, Campaign> {
  const owners = new Map<string, Campaign>();
  for (const campaign of campaigns) {
    const jobId = dealEditingJobId(campaign, invoices);
    if (jobId && !owners.has(jobId)) owners.set(jobId, campaign);
  }
  return owners;
}

function toEditingCost(transaction: EditorTransactionRecord | undefined): DealEditingCost | null {
  // A cancelled cut never happened commercially, the convention every editor
  // figure already follows.
  if (!transaction || transaction.status.trim().toLowerCase() === "cancelled") return null;
  return {
    transactionId: transaction.id,
    video: transaction.video.trim(),
    editor: transaction.editor.trim(),
    amount: roundMoney(Math.max(0, transaction.amount ?? 0)),
    paid: isPaidEditorStatus(transaction.status),
  };
}

function newestFirst(a: { date: string; createdAt: string }, b: { date: string; createdAt: string }): number {
  return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
}

/**
 * Every deal with what it cost to make joined on: its editing job and the
 * expenses recorded against it. Derived on every read, so an expense added on
 * the Payments page or an editor's amount changed in the workspace shows on
 * the deal at once, with nothing written to the deal itself.
 */
export function attachDealCosts(
  campaigns: Campaign[],
  invoices: Pick<InvoiceRecord, "id" | "status" | "editorTransactionId">[],
  expenses: ExpenseRecord[],
  editorTransactions: EditorTransactionRecord[]
): Campaign[] {
  const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const transactionById = new Map(editorTransactions.map((transaction) => [transaction.id, transaction]));
  const expensesByDeal = new Map<string, ExpenseRecord[]>();
  for (const expense of expenses) {
    if (!expense.campaignId) continue;
    const list = expensesByDeal.get(expense.campaignId);
    if (list) list.push(expense);
    else expensesByDeal.set(expense.campaignId, [expense]);
  }
  // One job costs one deal: a second deal pointing at the same edit would
  // count its cost twice across the book.
  const jobOwners = editingJobDeals(campaigns, invoiceById);

  return campaigns.map((campaign) => {
    const jobId = dealEditingJobId(campaign, invoiceById);
    const editing = jobId && jobOwners.get(jobId)?.id === campaign.id ? toEditingCost(transactionById.get(jobId)) : null;
    const dealExpenses = [...(expensesByDeal.get(campaign.id) ?? [])].sort(newestFirst);
    const costs: DealCosts = {
      editing,
      expenses: dealExpenses,
      total: sumMoney([
        editing?.amount ?? 0,
        ...dealExpenses.filter((expense) => expense.reimbursement === null).map((expense) => expense.amount),
      ]),
      reimbursementOwed: sumMoney(dealExpenses.filter(isReimbursementOwed).map((expense) => expense.amount)),
    };
    return { ...campaign, costs };
  });
}

/**
 * What a deal leaves once its costs are paid: its cash, renewals included,
 * less editing and the expenses the business bears (one the brand pays back
 * is not a cost). Barter is left out because it can't pay a cost. Null when
 * the deal's costs weren't read.
 */
export function dealCashAfterCosts(
  campaign: Pick<Campaign, "cash" | "costs" | "usage">
): { cash: number; costs: number; kept: number } | null {
  if (!campaign.costs) return null;
  const cash = sumMoney([campaign.cash, ...campaign.usage.renewals.map((renewal) => renewal.amount)]);
  return { cash, costs: campaign.costs.total, kept: roundMoney(cash - campaign.costs.total) };
}

// --- Money out ----------------------------------------------------------------------

export type OutflowCategory = ExpenseCategory | "editing";

export function outflowCategoryLabel(category: OutflowCategory): string {
  return category === "editing" ? "Editing" : expenseCategoryLabel(category);
}

/** One sum of money that went out, as the Payments page and the year's export list it. */
export interface OutflowRow {
  /** The expense's id, or the editor transaction's. */
  id: string;
  source: "expense" | "editing";
  /** yyyy-mm-dd the money left. */
  date: string;
  /**
   * An editor payment marked paid before paid dates were recorded: `date` is
   * the day the cut was delivered (or assigned), not the day it was paid.
   */
  estimated: boolean;
  /** Start year of the financial year `date` falls in. */
  fy: number | null;
  amount: number;
  category: OutflowCategory;
  /** The expense's description, or the video that was edited. */
  description: string;
  /** Who edited, on an editor payment. */
  editor: string | null;
  campaignId: string | null;
  /** The deal's name now; DELETED_DEAL_LABEL when its id no longer resolves; null for no deal. */
  dealLabel: string | null;
  paidBy: Payer | null;
  /** How a cost a partner paid is settled (see lib/partners.ts); null when undecided or the business paid. */
  settlement: PartnerSettlement | null;
  /** Whether the deal's brand pays it back, and when it did; null for a cost the business bears and for editing. */
  reimbursement: ExpenseReimbursement | null;
  method: PaymentMethod | null;
  receiptUrl: string | null;
  note: string;
}

function dealLabelFor(campaignId: string | null, deals: ReadonlyMap<string, Campaign>): string | null {
  if (!campaignId) return null;
  const deal = deals.get(campaignId);
  return deal ? dealName(deal) : DELETED_DEAL_LABEL;
}

/**
 * Every sum that went out, newest first: each expense, and each editor job
 * marked paid in the workspace (by the day it was paid, or by its delivery
 * date and flagged as estimated when it predates paid dates). Editor work not
 * yet paid isn't here: it hasn't left the account.
 */
export function outflowRows(
  expenses: ExpenseRecord[],
  editorTransactions: EditorTransactionRecord[],
  campaigns: Campaign[],
  invoices: Pick<InvoiceRecord, "id" | "status" | "editorTransactionId">[]
): OutflowRow[] {
  const deals = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
  const jobOwners = editingJobDeals(campaigns, new Map(invoices.map((invoice) => [invoice.id, invoice])));
  const rows: OutflowRow[] = expenses.map((expense) => ({
    id: expense.id,
    source: "expense",
    date: expense.date,
    estimated: false,
    fy: financialYearStart(expense.date),
    amount: expense.amount,
    category: expense.category,
    description: expense.description,
    editor: null,
    campaignId: expense.campaignId,
    dealLabel: dealLabelFor(expense.campaignId, deals),
    paidBy: expense.paidBy,
    settlement: expense.settlement,
    reimbursement: expense.reimbursement,
    method: expense.method,
    receiptUrl: expense.receiptUrl,
    note: expense.note,
  }));

  for (const transaction of editorTransactions) {
    if (!isPaidEditorStatus(transaction.status)) continue;
    const amount = roundMoney(Math.max(0, transaction.amount ?? 0));
    if (amount === 0) continue;
    const paidOn = toIsoDate(transaction.paidDate ?? "");
    const date = paidOn || toIsoDate(transaction.deliveryDate) || toIsoDate(transaction.videoDate);
    if (!date) continue;
    const deal = jobOwners.get(transaction.id) ?? null;
    const paidBy = toPayer(transaction.paidBy) ?? null;
    rows.push({
      id: transaction.id,
      source: "editing",
      date,
      estimated: paidOn === "",
      fy: financialYearStart(date),
      amount,
      category: "editing",
      description: transaction.video.trim(),
      editor: transaction.editor.trim() || null,
      campaignId: deal?.id ?? null,
      dealLabel: deal ? dealName(deal) : null,
      paidBy,
      settlement: isPartner(paidBy) ? toPartnerSettlement(transaction.settlement) : null,
      reimbursement: null,
      method: toPaymentMethod(transaction.paymentMethod) ?? null,
      receiptUrl: null,
      note: "",
    });
  }

  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description));
}

// --- Paid back --------------------------------------------------------------------

/** One expense the deal's brand paid back, as money in. */
export interface ReimbursementRow {
  /** The expense's id. */
  id: string;
  /** yyyy-mm-dd the brand paid it back. */
  date: string;
  /** Start year of the financial year `date` falls in. */
  fy: number | null;
  amount: number;
  /** What was bought. */
  description: string;
  /** The brand that paid it back; DELETED_DEAL_LABEL when its deal no longer resolves. */
  brand: string;
  /** The deal, by the name the campaigns table finds it under; null when it no longer resolves. */
  deal: string | null;
}

/**
 * Every expense the brand has paid back, by the day it did, newest first. The
 * purchase itself stays among the outflows: the two are the money leaving and
 * coming back, and neither is a cost or income.
 */
export function reimbursementRows(
  expenses: ExpenseRecord[],
  campaigns: Pick<Campaign, "id" | "brand" | "campaign">[]
): ReimbursementRow[] {
  const deals = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
  const rows: ReimbursementRow[] = [];
  for (const expense of expenses) {
    const receivedOn = expense.reimbursement?.receivedOn ?? "";
    if (!receivedOn || !expense.campaignId) continue;
    const deal = deals.get(expense.campaignId);
    rows.push({
      id: expense.id,
      date: receivedOn,
      fy: financialYearStart(receivedOn),
      amount: expense.amount,
      description: expense.description,
      brand: deal ? deal.brand.trim() || dealName(deal) : DELETED_DEAL_LABEL,
      deal: deal ? campaignLabel(deal.campaign, deal.brand) : null,
    });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || a.description.localeCompare(b.description));
}

/** What brands still owe back across every expense they reimburse. */
export function reimbursementsOwed(expenses: Pick<ExpenseRecord, "amount" | "reimbursement">[]): number {
  return sumMoney(expenses.filter(isReimbursementOwed).map((expense) => expense.amount));
}

/** The receipt for a purchase the brand pays back, as the deal's invoice PDF carries it after its last page. */
export interface InvoiceReceipt {
  /** The expense's id. */
  expenseId: string;
  /** https address of the uploaded photo or PDF. */
  url: string;
  /** What was bought. */
  description: string;
  amount: number;
  /** yyyy-mm-dd the money went out. */
  date: string;
}

/**
 * The receipts a deal's invoice PDF ends with: every expense recorded against
 * the deal that its brand pays back and that has a receipt uploaded, in the
 * order they were bought. They are the brand's proof of what it is asked to
 * repay, so one already paid back stays on: the invoice is the same document
 * either way.
 */
export function invoiceReceipts(
  expenses: Pick<
    ExpenseRecord,
    "id" | "campaignId" | "reimbursement" | "receiptUrl" | "description" | "amount" | "date" | "createdAt"
  >[],
  campaignId: string
): InvoiceReceipt[] {
  return expenses
    .filter((expense) => expense.campaignId === campaignId && expense.reimbursement !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt))
    .flatMap((expense) =>
      expense.receiptUrl
        ? [
            {
              expenseId: expense.id,
              url: expense.receiptUrl,
              description: expense.description,
              amount: expense.amount,
              date: expense.date,
            },
          ]
        : []
    );
}

/** The deal an invoice's PDF takes its receipts from, with the ones it would carry now. */
export interface InvoiceReceiptDeal {
  campaignId: string;
  receipts: InvoiceReceipt[];
}

/** For the editor of an invoice that bills `campaign`, read with its costs joined on (see attachDealCosts). */
export function invoiceReceiptDeal(campaign: Pick<Campaign, "id" | "costs">): InvoiceReceiptDeal {
  return { campaignId: campaign.id, receipts: invoiceReceipts(campaign.costs?.expenses ?? [], campaign.id) };
}

export interface OutflowTotals {
  total: number;
  editing: number;
  expenses: number;
  /** The part of `editing` filed by an estimated date. */
  estimated: number;
  /** Every category with money in it, biggest first. */
  byCategory: { category: OutflowCategory; amount: number }[];
  /** Whose account it came out of, in the usual order; `payer` null for "not recorded". */
  byPayer: { payer: Payer | null; amount: number }[];
}

export function summarizeOutflows(rows: OutflowRow[]): OutflowTotals {
  const sum = (match: (row: OutflowRow) => boolean) => sumMoney(rows.filter(match).map((row) => row.amount));
  const categories = [...new Set(rows.map((row) => row.category))];
  const payers: (Payer | null)[] = [...PAYERS, null];
  return {
    total: sum(() => true),
    editing: sum((row) => row.source === "editing"),
    expenses: sum((row) => row.source === "expense"),
    estimated: sum((row) => row.estimated),
    byCategory: categories
      .map((category) => ({ category, amount: sum((row) => row.category === category) }))
      .sort((a, b) => b.amount - a.amount),
    byPayer: payers
      .map((payer) => ({ payer, amount: sum((row) => row.paidBy === payer) }))
      .filter((entry) => entry.amount > 0),
  };
}

/**
 * What expenses took out of each month, keyed "YYYY-MM" like the earnings
 * months, for the margin line under the earnings chart. One the brand pays
 * back is left out, as its refund is left out of the earnings.
 */
export function expenseCostByMonth(
  expenses: Pick<ExpenseRecord, "date" | "amount" | "reimbursement">[]
): Map<string, number> {
  const byMonth = new Map<string, number>();
  for (const expense of expenses) {
    if (expense.reimbursement !== null) continue;
    const month = expense.date.slice(0, 7);
    byMonth.set(month, roundMoney((byMonth.get(month) ?? 0) + expense.amount));
  }
  return byMonth;
}

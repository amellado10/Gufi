// Project expense categories and validation (pure).
import { z } from "zod";
import { parseMoneyToCents } from "@/features/pipeline/model";
import type { Enums } from "@/types/database";

export type ExpenseCategory = Enums<"expense_category">;
export const EXPENSE_CATEGORIES: { value: ExpenseCategory; label: string }[] = [
  { value: "software", label: "Software, apps & themes" },
  { value: "contractor", label: "Contractor / freelancer" },
  { value: "advertising", label: "Advertising" },
  { value: "hosting", label: "Hosting & domains" },
  { value: "assets", label: "Photos, fonts & assets" },
  { value: "travel", label: "Travel" },
  { value: "other", label: "Other" },
];
export const categoryLabel = (c: ExpenseCategory) => EXPENSE_CATEGORIES.find((x) => x.value === c)?.label ?? c;

export const expenseInput = z
  .object({
    spent_on: z.iso.date("Use a valid date."),
    description: z.string().trim().min(1, "Describe the expense.").max(300),
    vendor: z
      .string()
      .trim()
      .max(160)
      .optional()
      .transform((v) => v || null),
    category: z.enum(EXPENSE_CATEGORIES.map((c) => c.value) as [ExpenseCategory, ...ExpenseCategory[]]),
    amount: z.string().trim(),
    notes: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .transform((v) => v || null),
  })
  .superRefine((v, ctx) => {
    const c = parseMoneyToCents(v.amount);
    if (c === "invalid" || c === null || c <= 0) ctx.addIssue({ code: "custom", path: ["amount"], message: "Enter an amount like 180 or 1,250.00." });
  })
  .transform(({ amount, ...rest }) => ({ ...rest, amount_cents: parseMoneyToCents(amount) as number }));

export const moneyInput = z
  .object({
    contract: z.string().trim(),
    tax_rate_bps: z.enum(["700", "0"]).transform(Number),
    collected: z.string().trim().optional().default(""),
    invoice_ref: z
      .string()
      .trim()
      .max(60)
      .optional()
      .transform((v) => v || null),
    payment_due_date: z
      .string()
      .trim()
      .optional()
      .transform((v) => v || null)
      .pipe(z.iso.date("Use a valid date.").nullable()),
    notes: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .transform((v) => v || null),
  })
  .superRefine((v, ctx) => {
    const c = parseMoneyToCents(v.contract);
    if (c === "invalid" || c === null) ctx.addIssue({ code: "custom", path: ["contract"], message: "Enter the contract amount before tax, like 2,500." });
    if (parseMoneyToCents(v.collected) === "invalid") ctx.addIssue({ code: "custom", path: ["collected"], message: "Enter an amount like 1,250 (or leave empty)." });
  })
  .transform(({ contract, collected, ...rest }) => {
    const contract_cents = parseMoneyToCents(contract) as number;
    const collected_cents = (parseMoneyToCents(collected) as number | null) ?? 0;
    const tax = Number((BigInt(contract_cents) * BigInt(rest.tax_rate_bps) + BigInt(5000)) / BigInt(10000));
    return { ...rest, contract_cents, collected_cents, outstanding_cents: Math.max(contract_cents + tax - collected_cents, 0) };
  });

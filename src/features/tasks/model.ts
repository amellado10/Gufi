// Task labels, ordering and grouping. Pure: tested in tests/unit/tasks.test.ts.
import { z } from "zod";
import { CircleCheck, CircleDashed, CircleDot, Eye, Inbox, type LucideIcon } from "lucide-react";
import type { Enums } from "@/types/database";

export type TaskStatus = Enums<"task_status">;
export type TaskPriority = Enums<"task_priority">;

export const TASK_STATUSES: TaskStatus[] = ["backlog", "todo", "in_progress", "review", "done"];
export const TASK_STATUS: Record<TaskStatus, { label: string; icon: LucideIcon }> = {
  backlog: { label: "Backlog", icon: Inbox },
  todo: { label: "To do", icon: CircleDashed },
  in_progress: { label: "In progress", icon: CircleDot },
  review: { label: "Review", icon: Eye },
  done: { label: "Done", icon: CircleCheck },
};

export const TASK_PRIORITIES: TaskPriority[] = ["low", "medium", "high", "urgent"];
export const PRIORITY: Record<TaskPriority, { label: string; tone: "neutral" | "info" | "warning" | "critical"; rank: number }> = {
  low: { label: "Low", tone: "neutral", rank: 0 },
  medium: { label: "Medium", tone: "info", rank: 1 },
  high: { label: "High", tone: "warning", rank: 2 },
  urgent: { label: "Urgent", tone: "critical", rank: 3 },
};

// Card order within a column: a number between its neighbours (no renumbering needed on a move).
export function positionBetween(before: number | null, after: number | null): number {
  if (before === null && after === null) return 1000;
  if (before === null) return (after as number) - 1000;
  if (after === null) return before + 1000;
  return (before + after) / 2;
}

// When gaps get too small to split again, renumber the column 1000, 2000, …
export function needsRenumber(positions: number[]): boolean {
  const sorted = [...positions].sort((a, b) => a - b);
  return sorted.some((p, i) => i > 0 && p - sorted[i - 1] < 1e-6);
}

export type DueGroup = "overdue" | "today" | "week" | "later" | "none";
export const DUE_GROUPS: { key: DueGroup; label: string }[] = [
  { key: "overdue", label: "Overdue" },
  { key: "today", label: "Today" },
  { key: "week", label: "Next 7 days" },
  { key: "later", label: "Later" },
  { key: "none", label: "No due date" },
];
export function dueGroup(due: string | null, today: string): DueGroup {
  if (!due) return "none";
  if (due < today) return "overdue";
  if (due === today) return "today";
  const days = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return days <= 7 ? "week" : "later";
}

const optionalDate = z
  .string()
  .trim()
  .transform((v) => v || null)
  .pipe(z.iso.date("Use a valid date.").nullable())
  .optional()
  .transform((v) => v ?? null);

export const taskInput = z.object({
  title: z.string().trim().min(1, "Give the task a title.").max(300),
  description: z
    .string()
    .max(20000)
    .optional()
    .transform((v) => (v ?? "").trim() || null),
  status: z.enum(TASK_STATUSES as [TaskStatus, ...TaskStatus[]]),
  priority: z.enum(TASK_PRIORITIES as [TaskPriority, ...TaskPriority[]]),
  due_date: optionalDate,
  estimate_hours: z
    .string()
    .trim()
    .optional()
    .transform((v, ctx) => {
      if (!v) return null;
      const n = Number(v.replace(",", "."));
      if (!Number.isFinite(n) || n <= 0 || n > 1000) {
        ctx.addIssue({ code: "custom", message: "Hours like 2 or 1.5" });
        return z.NEVER;
      }
      return Math.round(n * 60);
    }),
  blocked: z
    .string()
    .optional()
    .transform((v) => v === "on" || v === "true"),
  blocked_reason: z
    .string()
    .max(1000)
    .optional()
    .transform((v) => (v ?? "").trim() || null),
});

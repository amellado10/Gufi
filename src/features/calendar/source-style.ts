import { CalendarDays, CalendarRange, FileText, FolderKanban, ListTodo, Target, Users, Wallet, type LucideIcon } from "lucide-react";
import type { CalendarSource } from "./model";

// Each source has an icon and a text label as well as a tint (Güfi palette only: pink, white and
// light pink), so meaning never depends on colour alone.
export const SOURCE_STYLE: Record<CalendarSource, { icon: LucideIcon; chip: string }> = {
  meeting: { icon: Users, chip: "bg-primary text-primary-foreground hover:bg-primary-hover" },
  google: { icon: CalendarDays, chip: "border border-primary/60 bg-card text-foreground hover:bg-pink-50" },
  team: { icon: CalendarRange, chip: "border border-primary/60 bg-pink-50 text-foreground hover:bg-pink-100" },
  task: { icon: ListTodo, chip: "bg-pink-100 text-foreground hover:bg-pink-200" },
  project: { icon: FolderKanban, chip: "bg-pink-200 text-foreground hover:bg-pink-300" },
  deal: { icon: Target, chip: "border border-border-strong bg-pink-50 text-foreground hover:bg-pink-100" },
  proposal: { icon: FileText, chip: "border border-border-strong bg-pink-50 text-foreground hover:bg-pink-100" },
  payment: { icon: Wallet, chip: "border border-dashed border-primary/60 bg-card text-foreground hover:bg-pink-50" },
};

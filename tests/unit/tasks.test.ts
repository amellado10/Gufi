import { describe, expect, it } from "vitest";
import { dueGroup, needsRenumber, positionBetween, taskInput } from "@/features/tasks/model";

describe("task ordering", () => {
  it("places a card between, before or after its neighbours", () => {
    expect(positionBetween(null, null)).toBe(1000);
    expect(positionBetween(1000, 2000)).toBe(1500);
    expect(positionBetween(null, 1000)).toBe(0);
    expect(positionBetween(3000, null)).toBe(4000);
  });
  it("knows when a column needs renumbering", () => {
    expect(needsRenumber([1000, 1500, 2000])).toBe(false);
    expect(needsRenumber([1, 1 + 1e-9, 2])).toBe(true);
  });
});

describe("due groups", () => {
  it("groups by due date", () => {
    expect(dueGroup(null, "2026-11-29")).toBe("none");
    expect(dueGroup("2026-11-28", "2026-11-29")).toBe("overdue");
    expect(dueGroup("2026-11-29", "2026-11-29")).toBe("today");
    expect(dueGroup("2026-12-06", "2026-11-29")).toBe("week");
    expect(dueGroup("2026-12-07", "2026-11-29")).toBe("later");
  });
});

describe("task input", () => {
  it("reads hours and the blocked checkbox", () => {
    expect(taskInput.parse({ title: " Hero ", status: "todo", priority: "high", estimate_hours: "1,5", blocked: "on", blocked_reason: " logo " })).toMatchObject({
      title: "Hero",
      estimate_hours: 90,
      blocked: true,
      blocked_reason: "logo",
      due_date: null,
      description: null,
    });
    expect(taskInput.safeParse({ title: "x", status: "todo", priority: "high", estimate_hours: "-1" }).success).toBe(false);
  });
});

"use client";

// Project task board. Drag a card by its handle (pointer or keyboard: focus the handle, Space,
// arrows, Space) to reorder it or move it to another column. Order is saved; moves are optimistic
// and roll back if the server refuses. Each column has a quick "Add a task".
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { KeyboardCoordinateGetter } from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { CalendarClock, GripVertical, ListChecks, MessageSquare, OctagonExclamationPoint, Plus, TriangleExclamationPoint } from "lucide-react";
import { createTaskAction, moveTaskAction } from "./actions";
import { dueGroup, PRIORITY, TASK_STATUS, TASK_STATUSES, type TaskStatus } from "./model";
import type { TaskCard } from "./queries";

type People = Record<string, { initials: string; name: string }>;

function Card({ task, people, today, handle }: { task: TaskCard; people: People; today: string; handle?: React.ReactNode }) {
  const due = task.due_date ? dueGroup(task.due_date, today) : "none";
  const p = PRIORITY[task.priority];
  return (
    <div className="flex gap-1.5">
      {handle}
      <div className="min-w-0 flex-1">
        <Link href={`/tasks/${task.id}`} className="block text-sm font-semibold leading-snug hover:text-link hover:underline">
          {task.title}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
          {task.blocked && (
            <span className="inline-flex items-center gap-1 font-semibold text-status-critical">
              <OctagonExclamationPoint aria-hidden className="size-3.5" /> Blocked
            </span>
          )}
          {(task.priority === "high" || task.priority === "urgent") && (
            <span className={`inline-flex items-center gap-1 font-semibold ${p.tone === "critical" ? "text-status-critical" : "text-status-warning"}`}>
              <TriangleExclamationPoint aria-hidden className="size-3.5" /> {p.label}
            </span>
          )}
          {task.due_date && (
            <span className={`inline-flex items-center gap-1 ${task.status !== "done" && due === "overdue" ? "font-semibold text-status-critical" : due === "today" ? "font-semibold text-status-warning" : ""}`}>
              <CalendarClock aria-hidden className="size-3.5" />
              {task.status !== "done" && due === "overdue" ? "Overdue · " : due === "today" ? "Today · " : ""}
              {new Date(`${task.due_date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}
            </span>
          )}
          {task.subtasks.total > 0 && (
            <span className="tabular inline-flex items-center gap-1">
              <ListChecks aria-hidden className="size-3.5" /> {task.subtasks.done}/{task.subtasks.total}
            </span>
          )}
          {task.comments > 0 && (
            <span className="tabular inline-flex items-center gap-1">
              <MessageSquare aria-hidden className="size-3.5" /> {task.comments}
            </span>
          )}
          {task.assignees.length > 0 && (
            <span className="ml-auto flex -space-x-1.5">
              {task.assignees.slice(0, 3).map((id) => (
                <span key={id} title={people[id]?.name} className="flex size-6 items-center justify-center rounded-full border-2 border-card bg-pink-100 text-[10px] font-bold text-foreground">
                  {people[id]?.initials ?? "?"}
                </span>
              ))}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function SortableCard({ task, people, today }: { task: TaskCard; people: People; today: string }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`rounded-md border bg-card p-2.5 shadow-card ${task.blocked ? "border-status-critical/40" : "border-border"} ${isDragging ? "opacity-40" : ""}`}
    >
      <Card
        task={task}
        people={people}
        today={today}
        handle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...listeners}
            {...attributes}
            aria-label={`Move ${task.title}`}
            className="-ml-1 flex h-6 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:bg-accent active:cursor-grabbing"
          >
            <GripVertical aria-hidden className="size-4" />
          </button>
        }
      />
    </li>
  );
}

function QuickAdd({ projectId, status }: { projectId: string; status: TaskStatus }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1 inline-flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-card hover:text-foreground">
        <Plus aria-hidden className="size-3.5" /> Add a task
      </button>
    );
  }
  const submit = () =>
    start(async () => {
      const res = await createTaskAction({ projectId, title, status });
      if (res.ok) {
        setTitle("");
        setError(null);
        router.refresh();
      } else setError(res.message);
    });
  return (
    <form
      className="mt-1 space-y-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) submit();
      }}
    >
      <label className="sr-only" htmlFor={`add-${status}`}>
        New task in {TASK_STATUS[status].label}
      </label>
      <textarea
        id={`add-${status}`}
        autoFocus
        rows={2}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (title.trim()) submit();
          }
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="What needs doing?"
        className="w-full rounded-md border border-input bg-card px-2.5 py-1.5 text-sm focus-visible:border-brand"
      />
      {error && <p className="text-xs text-status-critical">{error}</p>}
      <div className="flex gap-1.5">
        <button type="submit" disabled={pending || !title.trim()} className="h-8 rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground disabled:opacity-50">
          {pending ? "Adding…" : "Add"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="h-8 rounded-md px-3 text-[13px] font-medium hover:bg-accent">
          Cancel
        </button>
      </div>
    </form>
  );
}

function Column({ status, tasks, people, today, projectId }: { status: TaskStatus; tasks: TaskCard[]; people: People; today: string; projectId: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: `column:${status}` });
  const Icon = TASK_STATUS[status].icon;
  return (
    <section aria-label={`${TASK_STATUS[status].label}: ${tasks.length}`} className={`flex w-[280px] shrink-0 flex-col rounded-lg border p-2 ${isOver ? "border-brand bg-pink-100" : "border-border bg-muted"}`}>
      <h2 className="flex items-center gap-1.5 px-1.5 pb-2 pt-1 text-[13px] font-bold">
        <Icon aria-hidden className="size-3.5 text-muted-foreground" />
        {TASK_STATUS[status].label} <span className="font-normal text-muted-foreground">{tasks.length}</span>
      </h2>
      <SortableContext id={`sortable:${status}`} items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="flex min-h-16 flex-col gap-2">
          {tasks.map((t) => (
            <SortableCard key={t.id} task={t} people={people} today={today} />
          ))}
        </ul>
      </SortableContext>
      <QuickAdd projectId={projectId} status={status} />
    </section>
  );
}

// Keyboard dragging: ← / → jump to the neighbouring column (the library's default only moves within
// a list); ↑ / ↓ keep the default reordering.
const boardKeyboardCoordinates: KeyboardCoordinateGetter = (event, args) => {
  if (event.code === "ArrowLeft" || event.code === "ArrowRight") {
    const overId = String(args.context.over?.id ?? args.context.active?.id ?? "");
    const container = args.context.droppableContainers.get(overId as never);
    const currentStatus = overId.startsWith("column:")
      ? (overId.slice(7) as TaskStatus)
      : ((container?.data.current as { sortable?: { containerId?: string } } | undefined)?.sortable?.containerId?.replace("sortable:", "") as TaskStatus | undefined);
    const index = currentStatus ? TASK_STATUSES.indexOf(currentStatus) : -1;
    const next = TASK_STATUSES[index + (event.code === "ArrowRight" ? 1 : -1)];
    const target = next ? args.context.droppableRects.get(`column:${next}` as never) : undefined;
    if (target) {
      event.preventDefault();
      return { x: target.left + target.width / 2 - (args.context.collisionRect?.width ?? 0) / 2, y: target.top + 8 };
    }
    return undefined;
  }
  return sortableKeyboardCoordinates(event, args);
};

export function TaskBoard({ projectId, tasks, people, today }: { projectId: string; tasks: TaskCard[]; people: People; today: string }) {
  const [items, setItems] = useState(tasks);
  const [synced, setSynced] = useState(tasks);
  if (synced !== tasks) {
    setSynced(tasks);
    setItems(tasks);
  }
  const [activeId, setActiveId] = useState<string | null>(null);
  const [startStatus, setStartStatus] = useState<TaskStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates }));

  const byStatus = useMemo(() => {
    const map = Object.fromEntries(TASK_STATUSES.map((s) => [s, [] as TaskCard[]])) as Record<TaskStatus, TaskCard[]>;
    for (const t of items) map[t.status].push(t);
    return map;
  }, [items]);
  const statusOf = (id: string): TaskStatus | null => {
    if (id.startsWith("column:")) return id.slice(7) as TaskStatus;
    return items.find((t) => t.id === id)?.status ?? null;
  };
  const title = (id: string | number) => items.find((t) => t.id === id)?.title ?? "task";

  // While dragging over another column, move the card there in the local list.
  const onDragOver = (e: DragOverEvent) => {
    const from = statusOf(String(e.active.id));
    const to = e.over ? statusOf(String(e.over.id)) : null;
    if (!from || !to || from === to) return;
    setItems((cur) => {
      const moving = cur.find((t) => t.id === e.active.id);
      if (!moving) return cur;
      const rest = cur.filter((t) => t.id !== e.active.id);
      const overIndex = rest.findIndex((t) => t.id === e.over!.id);
      const insertAt = overIndex >= 0 ? overIndex : rest.length;
      return [...rest.slice(0, insertAt), { ...moving, status: to }, ...rest.slice(insertAt)];
    });
  };

  const onDragEnd = (e: DragEndEvent) => {
    const id = String(e.active.id);
    setActiveId(null);
    const before = items;
    const to = e.over ? statusOf(String(e.over.id)) : null;
    if (!to) return;
    // Final order within the target column.
    let next = items;
    const column = items.filter((t) => t.status === to);
    const oldIndex = column.findIndex((t) => t.id === id);
    const overIndex = column.findIndex((t) => t.id === e.over!.id);
    if (oldIndex >= 0 && overIndex >= 0 && oldIndex !== overIndex) {
      const reordered = [...column];
      const [m] = reordered.splice(oldIndex, 1);
      reordered.splice(overIndex, 0, m);
      next = [...items.filter((t) => t.status !== to), ...reordered];
      setItems(next);
    }
    const finalColumn = next.filter((t) => t.status === to);
    const idx = finalColumn.findIndex((t) => t.id === id);
    const moved = startStatus !== to || oldIndex !== overIndex;
    if (!moved) return;
    start(async () => {
      const res = await moveTaskAction({ taskId: id, status: to, beforeId: finalColumn[idx - 1]?.id ?? null, afterId: finalColumn[idx + 1]?.id ?? null });
      if (!res.ok) {
        setItems(before.map((t) => (t.id === id ? { ...t, status: startStatus ?? t.status } : t)));
        setError(res.message);
      } else setError(null);
    });
  };

  const active = items.find((t) => t.id === activeId) ?? null;

  return (
    <>
      {error && (
        <p role="alert" className="mb-3 rounded-md border border-status-critical/20 bg-status-critical/8 px-3 py-2 text-sm text-status-critical">
          {error}
        </p>
      )}
      <DndContext
        id="task-board"
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={(e: DragStartEvent) => {
          setActiveId(String(e.active.id));
          setStartStatus(statusOf(String(e.active.id)));
        }}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActiveId(null);
          setItems(synced);
        }}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${title(active.id)}.`,
            onDragOver: ({ active, over }) => (over ? `${title(active.id)} is in ${TASK_STATUS[statusOf(String(over.id)) ?? "todo"].label}.` : `${title(active.id)} is not over a column.`),
            onDragEnd: ({ active, over }) => (over ? `${title(active.id)} dropped in ${TASK_STATUS[statusOf(String(over.id)) ?? "todo"].label}.` : `${title(active.id)} dropped.`),
            onDragCancel: ({ active }) => `Moving ${title(active.id)} was cancelled.`,
          },
          screenReaderInstructions: { draggable: "To move a task, press Space, use Left and Right to change column and Up and Down to reorder, then press Space again. Escape cancels." },
        }}
      >
        <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
          <div className="flex gap-3">
            {TASK_STATUSES.map((s) => (
              <Column key={s} status={s} tasks={byStatus[s]} people={people} today={today} projectId={projectId} />
            ))}
          </div>
        </div>
        <DragOverlay>
          {active ? (
            <div className="w-[264px] rotate-1 rounded-md border border-brand bg-card p-2.5 shadow-pop">
              <Card task={active} people={people} today={today} handle={<span className="flex h-6 w-5 items-center justify-center text-muted-foreground"><GripVertical aria-hidden className="size-4" /></span>} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </>
  );
}

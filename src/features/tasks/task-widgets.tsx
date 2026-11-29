"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { SubmitButton } from "@/components/ui/button";
import { FormMessage, TextArea } from "@/components/ui/form";
import { addCommentAction, createTaskAction, setTaskAssigneesAction, setTaskStatusAction } from "./actions";

export function AssigneePicker({ taskId, people, selected }: { taskId: string; people: { id: string; name: string }[]; selected: string[] }) {
  const router = useRouter();
  const [chosen, setChosen] = useState(selected);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id];
    setChosen(next);
    start(async () => {
      const res = await setTaskAssigneesAction(taskId, next);
      if (!res.ok) {
        setChosen(chosen);
        setError(res.message ?? "Couldn't update.");
      } else {
        setError(null);
        router.refresh();
      }
    });
  };
  return (
    <fieldset aria-busy={pending}>
      <legend className="sr-only">Assignees</legend>
      <ul className="space-y-1">
        {people.map((p) => (
          <li key={p.id}>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} />
              {p.name}
            </label>
          </li>
        ))}
      </ul>
      {error && <p className="mt-1 text-xs text-status-critical">{error}</p>}
    </fieldset>
  );
}

export function Subtasks({ taskId, items }: { taskId: string; items: { id: string; title: string; status: string }[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const done = items.filter((i) => i.status === "done").length;
  return (
    <div>
      {items.length > 0 && (
        <>
          <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done} aria-label="Subtasks done">
            <div className="h-full rounded-full bg-brand" style={{ width: `${(done / items.length) * 100}%` }} />
          </div>
          <ul className="mb-3 space-y-1.5">
            {items.map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  aria-label={`Mark "${s.title}" ${s.status === "done" ? "not done" : "done"}`}
                  checked={s.status === "done"}
                  onChange={(e) =>
                    start(async () => {
                      await setTaskStatusAction(s.id, e.target.checked ? "done" : "todo");
                      router.refresh();
                    })
                  }
                />
                <Link href={`/tasks/${s.id}`} className={`hover:text-link hover:underline ${s.status === "done" ? "text-muted-foreground line-through" : ""}`}>
                  {s.title}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          start(async () => {
            const res = await createTaskAction({ projectId: null, parentId: taskId, title, status: "todo" });
            if (res.ok) {
              setTitle("");
              setError(null);
              router.refresh();
            } else setError(res.message);
          });
        }}
      >
        <label className="sr-only" htmlFor="new-subtask">
          New subtask
        </label>
        <input id="new-subtask" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a subtask" className="h-9 min-w-0 flex-1 rounded-md border border-input bg-card px-2.5 text-sm focus-visible:border-brand" />
        <button type="submit" disabled={pending || !title.trim()} className="inline-flex h-9 items-center gap-1 rounded-md border border-border-strong bg-card px-3 text-[13px] font-semibold hover:bg-accent disabled:opacity-50">
          <Plus aria-hidden className="size-3.5" /> Add
        </button>
      </form>
      {error && <p className="mt-1 text-xs text-status-critical">{error}</p>}
    </div>
  );
}

export function CommentForm({ taskId }: { taskId: string }) {
  const [state, action] = useActionState(addCommentAction.bind(null, taskId), undefined);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) form.current?.reset();
  }, [state]);
  return (
    <form ref={form} action={action} className="space-y-2" noValidate>
      <FormMessage state={state?.ok ? undefined : state} />
      <TextArea label="Comment" name="body" rows={3} error={state?.errors?.body} defaultValue={state?.ok ? "" : state?.values?.body} placeholder="Updates, questions, links…" />
      <SubmitButton variant="secondary" size="sm" pendingLabel="Posting…">
        Comment
      </SubmitButton>
    </form>
  );
}

export function NewInternalTask() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        start(async () => {
          const res = await createTaskAction({ projectId: null, title, status: "todo", assignToMe: true });
          if (res.ok) {
            setTitle("");
            setError(null);
            router.refresh();
          } else setError(res.message);
        });
      }}
    >
      <label className="sr-only" htmlFor="new-internal">
        New task for me
      </label>
      <input id="new-internal" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a task for me (not tied to a project)" className="h-10 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm focus-visible:border-brand" />
      <button type="submit" disabled={pending || !title.trim()} className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-50">
        <Plus aria-hidden className="size-4" /> Add
      </button>
      {error && <p className="w-full text-xs text-status-critical">{error}</p>}
    </form>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleCheck, Clock, FileText, Plus, SquareKanban, Pencil, Trash, UserMinus } from "lucide-react";
import { z } from "zod";
import { requireWorkspace } from "@/lib/auth";
import { can, ROLE_LABELS } from "@/lib/roles";
import { daysBetween, formatDay, formatMoment, initials, todayIn } from "@/lib/format";
import { assignMemberAction, removeMemberAction, setProjectStatusAction } from "@/features/projects/actions";
import { AssignForm } from "@/features/projects/assign-form";
import { getProjectDetail } from "@/features/projects/queries";
import { PROJECT_STATUS, PROJECT_STATUSES } from "@/features/projects/status";
import { getRoster, memberLabel } from "@/features/workspace/roster";
import { getProjectFinance, getProjectSplit, listProjectExpenses } from "@/features/finance/queries";
import { deleteProjectExpenseAction } from "@/features/finance/actions";
import { categoryLabel } from "@/features/finance/expenses";
import { ExpenseForm, MoneyForm } from "@/features/finance/money-forms";
import { SplitEditor } from "@/features/finance/split-editor";
import { listPartnerOptions } from "@/features/pipeline/queries";
import { formatMoney } from "@/lib/money";
import { createScheduleInvoicesAction } from "@/features/invoices/actions";
import { displayStatus, invoiceNumber, STATUS as INVOICE_STATUS } from "@/features/invoices/model";
import { listInvoices, scheduleToInvoice } from "@/features/invoices/queries";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Project" };

export default async function ProjectPage({ params, searchParams }: PageProps<"/projects/[id]">) {
  const ws = await requireWorkspace();
  const { id } = await params;
  const { schedule } = await searchParams;
  if (!z.uuid().safeParse(id).success) notFound();
  const canSeeFinances = can(ws.role, "projects:finances");
  const [project, roster, finance] = await Promise.all([
    getProjectDetail(ws.organization.id, id),
    getRoster(ws.organization.id),
    canSeeFinances ? getProjectFinance(ws.organization.id, id) : Promise.resolve(null),
  ]);
  if (!project) notFound();
  const isAdmin = can(ws.role, "partners:read");
  const canEditMoney = can(ws.role, "finance:read");
  const split = finance && isAdmin ? await getProjectSplit(ws.organization.id, id, finance) : null;
  const partnerOptions = isAdmin ? await listPartnerOptions(ws.organization.id) : [];
  const expenses = canSeeFinances ? await listProjectExpenses(ws.organization.id, id) : [];
  const expensesTotal = expenses.reduce((a, e) => a + Number(e.amount_cents), 0);
  const commissionsTotal = split ? split.lines.reduce((a, l) => a + Number(l.cents), 0) : 0;
  const money = (cents: number | bigint) => formatMoney({ cents, currency: finance?.currency ?? ws.organization.default_currency });
  const canInvoice = can(ws.role, "invoices:manage");
  const [invoices, schedules] = canInvoice
    ? await Promise.all([listInvoices(ws.organization.id, { projectId: id }), scheduleToInvoice(ws.organization.id, id)])
    : [[], []];

  const s = PROJECT_STATUS[project.status];
  const today = todayIn(ws.organization.timezone);
  const open = ["planning", "active", "on_hold"].includes(project.status);
  const days = project.due_date ? daysBetween(today, project.due_date) : null;
  const memberIds = new Set((project.project_members ?? []).map((m) => m.user_id));
  const team = roster.filter((m) => memberIds.has(m.user_id));
  const owner = roster.find((m) => m.user_id === project.owner_id);
  const canWrite = can(ws.role, "projects:write");
  const canAssign = can(ws.role, "projects:assign");

  return (
    <>
      <PageHeader
        back={{ href: "/projects", label: "Projects" }}
        eyebrow={
          project.client ? (
            <Link href={`/clients/${project.client.id}`} className="hover:text-link hover:underline">
              {project.client.name}
            </Link>
          ) : undefined
        }
        title={project.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Badge tone={s.tone} icon={s.icon}>
              {s.label}
            </Badge>
            {owner && <span>Owner: {memberLabel(owner)}</span>}
          </span>
        }
        actions={
          <>
            <ButtonLink href={`/projects/${id}/board`}>
              <SquareKanban aria-hidden className="size-4" /> Board
            </ButtonLink>
            {canWrite && (
              <ButtonLink href={`/projects/${id}/edit`} variant="secondary">
                <Pencil aria-hidden className="size-4" /> Edit
              </ButtonLink>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card title="Overview">
            {project.description ? (
              <p className="whitespace-pre-wrap text-sm">{project.description}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No description yet.</p>
            )}
            <dl className="mt-5 grid gap-4 border-t border-border pt-5 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">Start</dt>
                <dd className="tabular">{formatDay(project.start_date, today)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">Due</dt>
                <dd className="tabular">
                  {formatDay(project.due_date, today)}
                  {open && days !== null && (
                    <span className={days < 0 ? " font-semibold text-status-critical" : " text-muted-foreground"}>
                      {days < 0 ? ` · ${-days}d overdue` : days === 0 ? " · today" : ` · in ${days}d`}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold text-muted-foreground">Last updated</dt>
                <dd className="tabular">{formatMoment(project.updated_at, ws.organization.timezone)}</dd>
              </div>
            </dl>
          </Card>

          {canWrite && (
            <Card title="Status" description="Changes are recorded in the audit log.">
              <div className="flex flex-wrap gap-2">
                {PROJECT_STATUSES.map((st) => {
                  const info = PROJECT_STATUS[st];
                  const current = st === project.status;
                  return (
                    <form key={st} action={setProjectStatusAction.bind(null, id, st)}>
                      <button
                        type="submit"
                        disabled={current}
                        aria-pressed={current}
                        className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-[13px] font-medium hover:bg-accent aria-pressed:border-brand aria-pressed:bg-pink-100 aria-pressed:font-semibold"
                      >
                        <info.icon aria-hidden className="size-3.5" />
                        {info.label}
                      </button>
                    </form>
                  );
                })}
              </div>
            </Card>
          )}

          {finance && (
            <Card
              title="Money"
              description={finance.source === "Entered in Güfi OS" ? `Entered in Güfi OS · updated ${formatDay(finance.as_of)}.` : `${finance.source} · as of ${formatDay(finance.as_of)}.`}
              action={
                finance.outstanding_cents > 0 ? (
                  <Badge tone="warning" icon={Clock}>
                    {money(finance.outstanding_cents)} to collect
                  </Badge>
                ) : (
                  <Badge tone="good" icon={CircleCheck}>
                    Nothing to collect
                  </Badge>
                )
              }
            >
              <dl className="grid gap-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Contract (before tax)</dt>
                  <dd className="tabular">{money(finance.contract_cents)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">ITBMS{finance.tax_rate_bps !== null ? ` ${finance.tax_rate_bps / 100}%` : ""}</dt>
                  <dd className="tabular">{finance.tax_cents !== null ? money(finance.tax_cents) : <span className="text-muted-foreground">Not in source</span>}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Total</dt>
                  <dd className="tabular">{finance.tax_cents !== null ? money(finance.contract_cents + finance.tax_cents) : "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Collected</dt>
                  <dd className="tabular">{finance.collected_cents !== null ? money(finance.collected_cents) : <span className="text-muted-foreground">Not in source</span>}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">To collect</dt>
                  <dd className="tabular font-semibold">{money(finance.outstanding_cents)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-muted-foreground">Invoiced in Güfi OS</dt>
                  <dd className="tabular">{money(finance.invoiced_cents)}</dd>
                </div>
              </dl>
              {(finance.invoice_ref || finance.payment_due_date || (finance.opening_collected_cents ?? 0) > 0) && (
                <p className="mt-3 text-xs text-muted-foreground">
                  {finance.opening_collected_cents !== null && finance.opening_collected_cents > 0 && `Includes ${money(finance.opening_collected_cents)} collected before Güfi OS invoices. `}
                  {finance.invoice_ref && `Earlier invoice: ${finance.invoice_ref}. `}
                  {finance.payment_due_date && `Due ${formatDay(finance.payment_due_date, today)}.`}
                </p>
              )}
              {finance.notes && <p className="mt-4 border-t border-border pt-4 text-[13px] text-muted-foreground">{finance.notes}</p>}
              {canEditMoney && (
                <details className="mt-4 border-t border-border pt-4">
                  <summary className="cursor-pointer text-sm font-semibold text-link hover:underline">Edit money</summary>
                  <div className="mt-4">
                    <MoneyForm
                      projectId={id}
                      defaults={{
                        contract: (finance.contract_cents / 100).toFixed(2),
                        tax_rate_bps: String(finance.tax_rate_bps ?? 700),
                        collected: finance.opening_collected_cents !== null ? (finance.opening_collected_cents / 100).toFixed(2) : "",
                        invoice_ref: finance.invoice_ref ?? "",
                        payment_due_date: finance.payment_due_date ?? "",
                        notes: finance.notes ?? "",
                      }}
                    />
                  </div>
                </details>
              )}
            </Card>
          )}
          {!finance && canEditMoney && (
            <Card title="Money" description="No contract recorded for this project yet. Admins and finance only.">
              <MoneyForm projectId={id} defaults={{}} />
            </Card>
          )}

          {canInvoice && (
            <section id="invoices" className="scroll-mt-20">
              <Card
                title="Invoices"
                description="Payments recorded on these invoices update the project's money."
                padded={false}
                action={
                  <ButtonLink href={`/invoices/new?project=${id}`} size="sm" variant="secondary">
                    <Plus aria-hidden className="size-3.5" /> New invoice
                  </ButtonLink>
                }
              >
                {schedule && (
                  <p role="status" className="border-b border-border bg-pink-25 px-5 py-2.5 text-sm">
                    {schedule === "error" ? "Couldn't create the invoices from the payment schedule." : `${schedule} draft invoice${schedule === "1" ? "" : "s"} created from the payment schedule. Review and issue each one when it's due.`}
                  </p>
                )}
                {schedules
                  .filter((p) => p.remaining > 0)
                  .map((p) => (
                    <form key={p.id} action={createScheduleInvoicesAction.bind(null, p.id, id)} className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-3 text-sm">
                      <span className="min-w-60 flex-1">
                        Proposal P-{String(p.number).padStart(4, "0")} has {p.remaining} payment{p.remaining === 1 ? "" : "s"} in its schedule without an invoice.
                      </span>
                      <button type="submit" className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-semibold text-primary-foreground hover:bg-primary-hover">
                        <FileText aria-hidden className="size-3.5" /> Create draft invoices
                      </button>
                    </form>
                  ))}
                {invoices.length === 0 ? (
                  <p className="px-5 py-4 text-sm text-muted-foreground">No invoices for this project yet.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {invoices.map((inv) => {
                      const st = INVOICE_STATUS[displayStatus(inv, today)];
                      return (
                        <li key={inv.id}>
                          <Link href={`/invoices/${inv.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm hover:bg-muted">
                            <span className="tabular w-24 font-semibold text-link">{invoiceNumber(inv.number)}</span>
                            <span className="tabular flex-1 text-muted-foreground">{inv.due_date ? `Due ${formatDay(inv.due_date, today)}` : "Not issued"}</span>
                            <span className="tabular">{formatMoney({ cents: inv.total_cents, currency: inv.currency })}</span>
                            <Badge tone={st.tone} icon={st.icon}>
                              {st.label}
                            </Badge>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            </section>
          )}

          {isAdmin && (
            <Card
              title="Commission"
              description="15% to whoever brought the client; the rest is shared between the people who did the work, and Güfi keeps what's left. On the contract before tax, payable as it's collected. Changing who brought the client also updates the deal. Admins only."
              padded={false}
            >
              {split && finance ? (
                <SplitEditor
                  projectId={id}
                  contractCents={finance.contract_cents}
                  currency={finance.currency}
                  partners={partnerOptions}
                  initial={{
                    origination: split.lines.find((l) => l.role === "origination")?.partnerId ?? null,
                    team: split.lines.filter((l) => l.role === "delivery").map((l) => ({ partnerId: l.partnerId, percentBps: l.percentBps })),
                  }}
                />
              ) : (
                <p className="px-5 py-4 text-sm text-muted-foreground">Set the contract in Money first; commissions are a percentage of it.</p>
              )}
            </Card>
          )}

          {canSeeFinances && (
            <Card title="Expenses" description="Costs paid for this project: software, contractors, ads… Amounts as paid, in USD." padded={false}>
              {expenses.length > 0 && (
                <ul className="divide-y divide-border">
                  {expenses.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-5 py-3 text-sm">
                      <span className="tabular w-20 shrink-0 text-xs text-muted-foreground">{formatDay(x.spent_on, today)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{x.description}</span>
                        <span className="block text-xs text-muted-foreground">{[categoryLabel(x.category), x.vendor].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="tabular font-semibold">{money(Number(x.amount_cents))}</span>
                      {(canEditMoney || x.created_by === ws.user.id) && (
                        <form action={deleteProjectExpenseAction.bind(null, x.id, id)}>
                          <button type="submit" aria-label={`Delete expense ${x.description}`} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-status-critical">
                            <Trash aria-hidden className="size-3.5" />
                          </button>
                        </form>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {finance && (
                <dl className="tabular space-y-1.5 border-t border-border bg-muted px-5 py-4 text-sm">
                  <div className="flex justify-between">
                    <dt>Contract (before tax)</dt>
                    <dd>{money(finance.contract_cents)}</dd>
                  </div>
                  {isAdmin && (
                    <div className="flex justify-between">
                      <dt>Commissions</dt>
                      <dd>− {money(commissionsTotal)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <dt>Expenses</dt>
                    <dd>− {money(expensesTotal)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-border pt-2 font-bold">
                    <dt>{isAdmin ? "Güfi keeps" : "Before commissions"}</dt>
                    <dd className={finance.contract_cents - (isAdmin ? commissionsTotal : 0) - expensesTotal < 0 ? "text-status-critical" : ""}>
                      {money(finance.contract_cents - (isAdmin ? commissionsTotal : 0) - expensesTotal)}
                      {finance.contract_cents > 0 && (
                        <span className="ml-1.5 font-normal text-muted-foreground">
                          ({Math.round(((finance.contract_cents - (isAdmin ? commissionsTotal : 0) - expensesTotal) / finance.contract_cents) * 100)}%)
                        </span>
                      )}
                    </dd>
                  </div>
                </dl>
              )}
              <div className="border-t border-border p-5">
                <ExpenseForm projectId={id} today={today} />
              </div>
            </Card>
          )}

          <Card title="Coming to projects" description="Next on the roadmap for this page.">
            <p className="text-sm text-muted-foreground">
              Milestones, time tracking and the budget baseline will live here as those modules ship. Tasks are on the project&apos;s Board.
            </p>
          </Card>
        </div>

        <Card title="Team" description={`${team.length} ${team.length === 1 ? "person" : "people"}`} padded={false}>
          <ul className="divide-y divide-border">
            {team.map((m) => (
              <li key={m.user_id} className="flex items-center gap-3 px-5 py-3">
                <span aria-hidden className="gufi-corner flex size-8 shrink-0 items-center justify-center bg-pink-100 text-[11px] font-bold text-foreground">
                  {initials(m.full_name, m.email)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{memberLabel(m)}</span>
                  <span className="block truncate text-xs text-muted-foreground">{m.title || ROLE_LABELS[m.role]}</span>
                </span>
                {canAssign && (
                  <form action={removeMemberAction.bind(null, id, m.user_id)}>
                    <button
                      type="submit"
                      aria-label={`Remove ${memberLabel(m)} from the project`}
                      title="Remove from project"
                      className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-status-critical"
                    >
                      <UserMinus aria-hidden className="size-4" />
                    </button>
                  </form>
                )}
              </li>
            ))}
            {team.length === 0 && <li className="px-5 py-4 text-sm text-muted-foreground">No one is assigned yet.</li>}
          </ul>
          {canAssign && (
            <div className="border-t border-border p-5">
              <AssignForm
                action={assignMemberAction.bind(null, id)}
                options={roster.filter((m) => !memberIds.has(m.user_id)).map((m) => ({ value: m.user_id, label: `${memberLabel(m)} · ${ROLE_LABELS[m.role]}` }))}
              />
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

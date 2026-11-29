import { CircleCheck, CircleQuestionMark, CircleX, Clock, Mail, Video } from "lucide-react";
import { formatMoment } from "@/lib/format";
import { Badge, type Tone } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button-styles";
import { Card } from "@/components/ui/card";
import { sendInviteAction, updateInviteGuestsAction } from "./invite-actions";
import { InviteForm } from "./invite-form";
import type { getInviteContext } from "./queries";

type Context = Awaited<ReturnType<typeof getInviteContext>>;

const RESPONSE: Record<string, { label: string; tone: Tone; icon: typeof CircleCheck }> = {
  accepted: { label: "Accepted", tone: "good", icon: CircleCheck },
  declined: { label: "Declined", tone: "critical", icon: CircleX },
  tentative: { label: "Maybe", tone: "warning", icon: CircleQuestionMark },
  needsAction: { label: "No answer yet", tone: "neutral", icon: Clock },
};

export function InviteCard({
  event,
  ctx,
  canEdit,
  isSender,
  senderName,
  teammates,
  timeZone,
}: {
  event: { id: string; google_event_id: string | null; invite_sent_at: string | null; meeting_url: string | null };
  ctx: Context;
  canEdit: boolean;
  isSender: boolean;
  senderName: string;
  teammates: { email: string; name: string }[];
  timeZone: string;
}) {
  const sent = Boolean(event.google_event_id);
  const writable = ctx.connection?.status === "connected" && ctx.connection.canWrite;

  if (!sent) {
    if (!canEdit || !ctx.googleReady) return null;
    return (
      <Card title="Invite guests" description="Sends a Google Calendar invite from your calendar. Clients can accept or decline; Google emails them.">
        {writable ? (
          <InviteForm
            mode="send"
            action={sendInviteAction.bind(null, event.id)}
            contacts={ctx.contacts}
            selected={ctx.guests.map((g) => g.contact_id).filter((x): x is string => Boolean(x))}
            extraDefault={ctx.guests.filter((g) => !g.contact_id).map((g) => g.email).join(", ")}
            teammates={teammates}
            senderEmail={ctx.connection?.email ?? null}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <p className="min-w-60 flex-1 text-muted-foreground">
              {ctx.connection
                ? "Your Google connection is read-only. Reconnect and allow editing events to send invites."
                : "Connect your Google Calendar to send invites from it."}
            </p>
            <a href="/api/integrations/google/start" className={buttonClass("secondary", "sm")}>
              {ctx.connection ? "Reconnect Google Calendar" : "Connect Google Calendar"}
            </a>
          </div>
        )}
      </Card>
    );
  }

  // Sent: who's invited and how they answered (live for the sender).
  const responses = new Map((ctx.live?.guests ?? []).map((g) => [g.email, g.response]));
  const list = [...new Map([...ctx.guests.map((g) => [g.email, g.name] as const), ...teammates.map((t) => [t.email.toLowerCase(), t.name] as const)]).entries()];
  return (
    <Card title="Invite" description={`Sent by ${senderName}${event.invite_sent_at ? ` · ${formatMoment(event.invite_sent_at, timeZone)}` : ""} through Google Calendar.`}>
      {event.meeting_url?.startsWith("https://meet.google.com/") && (
        <p className="mb-3 flex items-center gap-2 text-sm">
          <Video aria-hidden className="size-4 text-brand" />
          <a href={event.meeting_url} target="_blank" rel="noopener noreferrer" className="text-link hover:underline">
            {event.meeting_url}
          </a>
        </p>
      )}
      {ctx.liveError && (
        <p role="status" className="mb-3 text-sm text-status-warning">
          {ctx.liveError}
        </p>
      )}
      <ul className="divide-y divide-border rounded-md border border-border">
        {list.map(([email, name]) => {
          const r = responses.has(email) ? RESPONSE[responses.get(email)!] ?? RESPONSE.needsAction : null;
          return (
            <li key={email} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <Mail aria-hidden className="size-3.5 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">
                {name ? <span className="font-medium">{name} </span> : null}
                <span className="text-muted-foreground">{email}</span>
              </span>
              {r && (
                <Badge tone={r.tone} icon={r.icon}>
                  {r.label}
                </Badge>
              )}
            </li>
          );
        })}
      </ul>
      {isSender && writable ? (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-link">Change guests</summary>
          <div className="mt-3">
            <InviteForm
              mode="update"
              action={updateInviteGuestsAction.bind(null, event.id)}
              contacts={ctx.contacts}
              selected={ctx.guests.map((g) => g.contact_id).filter((x): x is string => Boolean(x))}
              extraDefault={ctx.guests.filter((g) => !g.contact_id).map((g) => g.email).join(", ")}
              teammates={teammates}
              senderEmail={ctx.connection?.email ?? null}
            />
          </div>
        </details>
      ) : isSender ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Reconnect Google Calendar (and allow editing events) to change guests.{" "}
          <a href="/api/integrations/google/start" className="text-link hover:underline">
            Reconnect
          </a>
        </p>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Only {senderName} can change the Google invite.</p>
      )}
    </Card>
  );
}

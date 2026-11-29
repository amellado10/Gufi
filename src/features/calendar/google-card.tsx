import { CalendarDays, TriangleExclamationPoint } from "lucide-react";
import { formatMoment } from "@/lib/format";
import { buttonClass } from "@/components/ui/button-styles";
import { disconnectGoogleAction } from "./actions";
import type { GoogleCalendarState } from "./queries";

// Messages after returning from Google (?google=…).
export const GOOGLE_RESULT: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "Google Calendar connected. Your events show here (only to you), and you can send meeting invites." },
  disconnected: { ok: true, text: "Google Calendar disconnected. Güfi OS no longer has access." },
  cancelled: { ok: false, text: "You cancelled the Google sign-in. Nothing was connected." },
  expired: { ok: false, text: "That sign-in link expired or didn't match. Try connecting again." },
  no_calendar_permission: { ok: false, text: "Google didn't grant calendar access. Connect again and keep the calendar box ticked." },
  not_configured: { ok: false, text: "Google Calendar isn't set up for Güfi OS yet." },
  error: { ok: false, text: "Couldn't connect Google Calendar. Try again in a minute." },
};

// A plain <a>: the start route redirects to Google, so it must be a full page navigation.
function ConnectLink({ label }: { label: string }) {
  return (
    <a href="/api/integrations/google/start" className={buttonClass("secondary", "sm")}>
      {label}
    </a>
  );
}

function DisconnectButton() {
  return (
    <form action={disconnectGoogleAction}>
      <button type="submit" className={buttonClass("ghost", "sm")}>
        Disconnect
      </button>
    </form>
  );
}

export function GoogleCard({ google, timeZone, isAdmin }: { google: GoogleCalendarState; timeZone: string; isAdmin: boolean }) {
  const wrap = "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border bg-card px-4 py-3 text-sm shadow-card";
  const icon = <CalendarDays aria-hidden className="size-4 shrink-0 text-brand" />;
  switch (google.state) {
    case "not_configured":
      return (
        <div className={wrap}>
          {icon}
          <p className="min-w-60 flex-1 text-muted-foreground">
            <span className="font-semibold text-foreground">Google Calendar: not set up yet.</span>{" "}
            {isAdmin ? "Add the Google keys to the environment (see docs/setup.md) to let everyone connect their calendar." : "An admin needs to finish the setup first."}
          </p>
        </div>
      );
    case "disconnected":
      return (
        <div className={wrap}>
          {icon}
          <p className="min-w-60 flex-1 text-muted-foreground">
            <span className="font-semibold text-foreground">See your Google Calendar here, and send meeting invites from it.</span> Güfi OS only changes your calendar when you send, update or cancel an invite. Only you see your events.
          </p>
          <ConnectLink label="Connect Google Calendar" />
        </div>
      );
    case "needs_reconnect":
      return (
        <div role="alert" className={`${wrap} border-status-warning/40`}>
          <TriangleExclamationPoint aria-hidden className="size-4 shrink-0 text-status-warning" />
          <p className="min-w-60 flex-1">
            <span className="font-semibold">Google Calendar needs you to connect again</span>
            {google.email ? ` (${google.email})` : ""}. Your Google events are hidden until you do.
          </p>
          <ConnectLink label="Reconnect" />
          <DisconnectButton />
        </div>
      );
    case "error":
      return (
        <div role="alert" className={`${wrap} border-status-warning/40`}>
          <TriangleExclamationPoint aria-hidden className="size-4 shrink-0 text-status-warning" />
          <p className="min-w-60 flex-1">
            <span className="font-semibold">Couldn&apos;t load your Google events</span> ({formatMoment(google.at, timeZone)}): {google.message} Everything else below is up to date.
          </p>
          <DisconnectButton />
        </div>
      );
    case "connected":
      return (
        <div className={wrap}>
          {icon}
          <p className="min-w-60 flex-1 text-muted-foreground">
            <span className="font-semibold text-foreground">Google Calendar connected</span>
            {google.email ? ` as ${google.email}` : ""} · only you see these events · updated {formatMoment(google.at, timeZone)}
            {!google.canWrite && " · read-only: reconnect to send meeting invites"}
          </p>
          {!google.canWrite && <ConnectLink label="Reconnect" />}
          <DisconnectButton />
        </div>
      );
  }
}

import Link from "next/link";
import { ExternalLink, Sparkles } from "lucide-react";
import { formatDay } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { KIND_LABEL, SOURCE_LABEL, URGENCY, type Urgency } from "./model";
import type { UpdateRow } from "./queries";

export function UrgencyBadge({ urgency }: { urgency: string | null }) {
  if (!urgency || !(urgency in URGENCY)) return <Badge tone="neutral">Not analysed yet</Badge>;
  const u = URGENCY[urgency as Urgency];
  return (
    <Badge tone={u.tone} icon={u.icon}>
      {u.label}
    </Badge>
  );
}

export function UpdateItem({ u, today, matches }: { u: UpdateRow; today: string; matches?: number }) {
  return (
    <li>
      <Link href={`/shopify/updates/${u.id}`} className="block px-5 py-3.5 hover:bg-muted">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="tabular">{formatDay(u.published_at.slice(0, 10), today)}</span>
          <span>·</span>
          <span>{SOURCE_LABEL[u.source]}</span>
          {u.kind && (
            <>
              <span>·</span>
              <span>{KIND_LABEL[u.kind] ?? u.kind}</span>
            </>
          )}
          {matches ? <span className="font-semibold text-primary">· {matches} client match{matches === 1 ? "" : "es"}</span> : null}
        </span>
        <span className="mt-1 flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block font-semibold">{u.title}</span>
            {u.analysis?.summary && <span className="mt-0.5 line-clamp-2 block text-sm text-muted-foreground">{u.analysis.summary}</span>}
          </span>
          <span className="shrink-0">
            <UrgencyBadge urgency={u.urgency} />
          </span>
        </span>
      </Link>
    </li>
  );
}

export function AiLabel() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border-strong bg-pink-50 px-2 py-0.5 text-[11px] font-semibold text-primary">
      <Sparkles aria-hidden className="size-3" /> Güfi AI · review before acting
    </span>
  );
}

export function SourceLink({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-link hover:underline">
      <ExternalLink aria-hidden className="size-3.5" /> Official source
    </a>
  );
}

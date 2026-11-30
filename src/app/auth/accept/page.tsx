import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/brand/logo";
import { acceptLinkInput } from "@/lib/accept-link";
import { AcceptForm } from "./accept-form";

// Opening this page uses nothing up (link previews, scanners); the button does. See src/lib/accept-link.ts.
export const metadata: Metadata = { title: "Join Güfi OS", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function AcceptPage({ searchParams }: PageProps<"/auth/accept">) {
  const params = await searchParams;
  const parsed = acceptLinkInput.safeParse({ token_hash: params.token_hash, type: params.type });
  const invite = parsed.success && parsed.data.type === "invite";

  return (
    <main className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-12">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(circle at 50% 40%, transparent 35%, rgb(255 63 118 / 0.16) 85%)" }}
      />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Wordmark className="h-12" />
          <p className="text-sm font-medium text-muted-foreground">Güfi OS · internal workspace</p>
        </div>
        <div className="gufi-corner border border-border bg-card p-6 shadow-pop sm:p-8">
          {parsed.success ? (
            <>
              <h1 className="text-xl font-bold">{invite ? "You're invited to Güfi OS" : "Set your password"}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {invite ? "Join the workspace, then choose your password." : "Continue to choose a new password."}
              </p>
              <AcceptForm tokenHash={parsed.data.token_hash} type={parsed.data.type} label={invite ? "Join Güfi OS" : "Continue"} />
            </>
          ) : (
            <>
              <h1 className="text-xl font-bold">This link isn&apos;t valid</h1>
              <p className="mt-1 text-sm text-muted-foreground">Ask the person who invited you for a new link.</p>
              <Link href="/sign-in" className="mt-6 inline-block text-sm font-semibold text-primary underline-offset-4 hover:underline">
                Go to sign in
              </Link>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

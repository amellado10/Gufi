"use client";

import { useActionState } from "react";
import { acceptLink } from "@/app/auth/actions";
import { SubmitButton } from "@/components/ui/button";
import { FormMessage } from "@/components/ui/form";

export function AcceptForm({ tokenHash, type, label }: { tokenHash: string; type: string; label: string }) {
  const [state, action] = useActionState(acceptLink, undefined);
  return (
    <form action={action} className="mt-6 space-y-4">
      <FormMessage state={state} />
      <input type="hidden" name="token_hash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <SubmitButton className="w-full" pendingLabel="One moment…">
        {label}
      </SubmitButton>
    </form>
  );
}

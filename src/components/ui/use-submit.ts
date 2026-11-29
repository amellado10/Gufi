"use client";

import { useTransition } from "react";

// React 19 resets a <form action={…}> after every submit, which un-ticks checkboxes whose state
// the component tracks itself (the DOM and the state then disagree). Forms with controlled
// checkboxes submit through this instead: same server action, no automatic reset.
export function useSubmitWithoutReset(formAction: (data: FormData) => void) {
  const [pending, startTransition] = useTransition();
  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  };
  return { onSubmit, pending };
}

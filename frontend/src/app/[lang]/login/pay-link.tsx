"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { sendPaymentLink, type PayLinkState } from "./pay-link-action";

/** On a suspended company's sign-in page: get the unpaid invoice's payment link by email. */
export function PayLink({ t }: { t: Dictionary["saas"]["payLink"] }) {
  const [state, action, pending] = useActionState<PayLinkState, FormData>(sendPaymentLink, {});
  if (state.result === "sent") return <p role="status" className="mb-5 text-sm text-success-700">{t.sent.replace("{email}", state.email ?? "")}</p>;
  return (
    <form action={action} className="mb-5 flex flex-col gap-2">
      <Button type="submit" variant="secondary" disabled={pending}>{t.button}</Button>
      {state.result && <p className="text-sm text-danger-700">{state.result === "limited" ? t.limited : t.none}</p>}
    </form>
  );
}

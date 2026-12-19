"use client";

import { useActionState } from "react";

type State = { error?: string };

/** Cancels an invitation link (the account stays; a new link can be sent later). */
export function CancelInvite({ action, fields, label, confirm, errorText }: {
  action: (prev: State, form: FormData) => Promise<State>; fields: Record<string, string | number>;
  label: string; confirm: string; errorText: (error: string) => string;
}) {
  const [state, run, pending] = useActionState<State, FormData>(action, {});
  return (
    <form action={run} onSubmit={(e) => { if (!window.confirm(confirm)) e.preventDefault(); }} className="inline">
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <button disabled={pending} className="font-semibold text-danger-700 hover:underline disabled:opacity-50">{label}</button>
      {state.error && <span role="alert" className="ms-2 text-danger-700">{errorText(state.error)}</span>}
    </form>
  );
}

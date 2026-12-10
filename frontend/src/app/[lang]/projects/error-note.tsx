import type { Dictionary } from "@/i18n/dictionaries";

/** An error from a project form: a known code, or Odoo's own message. */
export function ErrorNote({ t, error }: { t: Dictionary["projects"]; error?: string }) {
  if (!error) return null;
  const known = t.errors as Record<string, string>;
  return <p role="alert" className="rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{known[error] ?? `${t.errors.generic} ${error}`}</p>;
}

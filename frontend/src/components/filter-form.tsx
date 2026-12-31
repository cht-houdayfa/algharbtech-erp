"use client";

import Form from "next/form";
import type { ReactNode } from "react";

/** The search and filters of a list: they become the address. Choosing in a list applies it at once. */
export function FilterForm({ action, children }: { action: string; children: ReactNode }) {
  return (
    <Form action={action} scroll={false} className="flex flex-wrap items-center gap-2"
      onChange={(e) => { if (!(e.target instanceof HTMLInputElement && e.target.type === "search")) e.currentTarget.requestSubmit(); }}>
      {children}
    </Form>
  );
}

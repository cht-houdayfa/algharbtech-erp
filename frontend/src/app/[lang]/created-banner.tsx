"use client";

import { useSearchParams } from "next/navigation";

export function CreatedBanner({ template, param = "created" }: { template: string; param?: string }) {
  const name = useSearchParams().get(param);
  if (!name) return null;
  // A template without {name} is a plain message (the parameter is only a flag).
  const [before, after = ""] = template.includes("{name}") ? template.split("{name}") : [template];
  const shown = template.includes("{name}") ? name : "";
  return (
    <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">
      {before}{shown && <bdi>{shown}</bdi>}{after}
    </p>
  );
}

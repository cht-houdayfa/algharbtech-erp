"use client";

import { useSearchParams } from "next/navigation";

export function CreatedBanner({ template, param = "created" }: { template: string; param?: string }) {
  const name = useSearchParams().get(param);
  if (!name) return null;
  const [before, after] = template.split("{name}");
  return (
    <p role="status" className="mb-4 rounded-xl bg-success-100 px-4 py-3 text-sm font-medium text-success-700">
      {before}<bdi>{name}</bdi>{after}
    </p>
  );
}

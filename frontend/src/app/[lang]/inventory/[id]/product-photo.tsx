"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { PhotoInput } from "@/components/photo-input";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { productImage } from "@/lib/product-image";
import { savePhoto } from "./actions";

/** The product's picture on its page: saved as soon as it is taken. */
export function ProductPhoto({ t, locale, id, image }: { t: Dictionary["stock"]; locale: Locale; id: number; image: number | false }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const save = (photo: string) => start(async () => {
    const r = await savePhoto(locale, id, photo).catch(() => ({ error: t.photo.offline }));
    setError(r.error ?? null);
    if (!r.error) router.refresh();
  });
  return (
    <>
      <PhotoInput t={t.photo} src={image ? productImage(locale, id, image, 1024) : null} busy={pending} onPhoto={save}>
        {image && <button type="button" disabled={pending} onClick={() => save("")} className="text-danger-700 hover:underline disabled:opacity-50">{t.photo.remove}</button>}
      </PhotoInput>
      {error && <p role="alert" className="mt-3 rounded-xl bg-danger-100 px-3 py-2 text-sm text-danger-700">{error === "demo" ? t.errors.demo : error}</p>}
    </>
  );
}

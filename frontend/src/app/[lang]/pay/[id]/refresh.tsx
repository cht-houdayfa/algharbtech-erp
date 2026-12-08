"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the page while CMI's confirmation is on its way (a few seconds at most). */
export function Refresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    let left = 10;
    const timer = setInterval(() => {
      if (--left < 0) clearInterval(timer);
      else router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}

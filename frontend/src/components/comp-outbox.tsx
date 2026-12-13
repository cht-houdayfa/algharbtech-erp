"use client";

import { sendRatings } from "@/app/[lang]/teacher/skills/actions";
import { compOutbox } from "@/lib/comp-outbox";
import { OutboxBanner, type OutboxText } from "./outbox-banner";

/** Competency ratings made on this phone and not sent yet. */
export function CompOutbox({ t }: { t: OutboxText }) {
  return <OutboxBanner outbox={compOutbox} send={sendRatings} t={t} />;
}

"use client";

import { sendRoll } from "@/app/[lang]/school/roll-actions";
import { rollOutbox } from "@/lib/roll-outbox";
import { OutboxBanner, type OutboxText } from "./outbox-banner";

/** Rolls kept on this phone and not sent yet. */
export function RollOutbox({ t }: { t: OutboxText }) {
  return <OutboxBanner outbox={rollOutbox} send={sendRoll} t={t} />;
}

"use client";

import { sendObservations } from "@/app/[lang]/teacher/observe/actions";
import { obsOutbox } from "@/lib/obs-outbox";
import { OutboxBanner, type OutboxText } from "./outbox-banner";

/** Observations noted on this phone and not sent yet. */
export function ObsOutbox({ t }: { t: OutboxText }) {
  return <OutboxBanner outbox={obsOutbox} send={sendObservations} t={t} />;
}

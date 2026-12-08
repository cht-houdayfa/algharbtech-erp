"use server";

import { takePayLinkSlot } from "@/lib/rate-limit";
import { sendPayLink, subscriptionStatus } from "@/lib/saas";
import { currentDb } from "@/lib/tenant";

export type PayLinkState = { result?: "sent" | "none" | "limited"; email?: string };

/** The link goes only to the billing address on file, never to an address typed here. */
export async function sendPaymentLink(): Promise<PayLinkState> {
  const db = await currentDb();
  const status = await subscriptionStatus(db);
  if (!db || status?.state !== "suspended") return { result: "none" };
  if (!takePayLinkSlot(db)) return { result: "limited" };
  const sent = await sendPayLink(db);
  return sent?.sent ? { result: "sent", email: sent.email } : { result: "none" };
}

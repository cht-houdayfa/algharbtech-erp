import type { Tone } from "@/components/ui";
import type { SessionSummary } from "@/lib/pos";

export const stateTone: Record<SessionSummary["state"], Tone> = { open: "success", opening_control: "warning", closing_control: "warning", closed: "neutral" };

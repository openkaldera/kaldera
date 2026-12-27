import type { Tone } from "@openkaldera/ui";
import type { MaintenanceState } from "../model/domain";

export const STATE_TONE: Record<MaintenanceState, Tone> = { overdue: "bad", due_soon: "warn", ok: "ok", never: "neutral" };

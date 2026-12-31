import { z } from "zod";
import { apiFetch } from "@openkaldera/sdk";

const windSchema = z.object({ speed_ms: z.number(), toward_deg: z.number() });

/** The weather service's forecast wind over a volcano at a time and height above sea level. */
export const fetchWind = (volcano: string, at: string, heightM: number) =>
  apiFetch(`/api/weather/v1/forecasts/${encodeURIComponent(volcano)}/wind?${new URLSearchParams({ at, height_m: String(heightM) }).toString()}`, windSchema);

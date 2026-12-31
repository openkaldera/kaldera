import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiFetch } from "@openkaldera/sdk";

const n = z.number().nullable();
const time = z.string().nullable();

export const levelSchema = z.object({ pressure_hpa: z.number(), height_m: z.number(), speed_ms: z.number(), direction_deg: z.number(), temperature_c: n });
export const hourSchema = z.object({ at: z.string(), rain_mm: n, temperature_c: n, speed_ms: n, direction_deg: n, levels: z.array(levelSchema) });
export const forecastSchema = z.object({
  volcano: z.string(), display_name: z.string(), elevation_m: n, source: z.enum(["", "online", "file", "simulated"]), model: z.string(), attribution: z.string(),
  attribution_url: z.string(), state: z.enum(["ok", "stale", "none"]), fetched_at: time, until: time, problem: z.string(),
});
const listSchema = z.object({ configured: z.boolean(), forecasts: z.array(forecastSchema) });
const oneSchema = z.object({ forecast: forecastSchema, hours: z.array(hourSchema) });

export type Level = z.infer<typeof levelSchema>;
export type Hour = z.infer<typeof hourSchema>;
export type Forecast = z.infer<typeof forecastSchema>;

const API = "/api/weather/v1/forecasts";
const REFRESH = 5 * 60_000;

export const useForecasts = (enabled: boolean) =>
  useQuery({ queryKey: ["weather", "forecasts"], queryFn: () => apiFetch(API, listSchema), enabled, refetchInterval: REFRESH });

export const useHours = (volcano: string | null, from: string, to: string) =>
  useQuery({
    queryKey: ["weather", "hours", volcano, from, to],
    queryFn: () => apiFetch(`${API}/${encodeURIComponent(volcano!)}?${new URLSearchParams({ from, to }).toString()}`, oneSchema),
    enabled: volcano !== null,
    refetchInterval: REFRESH,
    placeholderData: (prev) => (prev?.forecast.volcano === volcano ? prev : undefined),
  });

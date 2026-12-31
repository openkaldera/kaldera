import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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

export const QUANTITIES = ["wind_speed", "wind_gust", "wind_direction", "temperature", "humidity", "pressure", "rain"] as const;
export type Quantity = (typeof QUANTITIES)[number];

export const recordSchema = z.object({ at: z.string(), speed_ms: n, gust_ms: n, direction_deg: n, temperature_c: n, humidity_pct: n, pressure_hpa: n, rain_mm: n });
export const stationSchema = z.object({
  id: z.string(), display_name: z.string(), volcano: z.string(), site_id: time, station: z.string(), lat: z.number(), lon: z.number(), elevation_m: n,
  channels: z.object({ wind_speed: z.string(), wind_gust: z.string(), wind_direction: z.string(), temperature: z.string(), humidity: z.string(), pressure: z.string(), rain: z.string() }).partial(),
  rain_total: z.boolean(), active: z.boolean(), state: z.enum(["ok", "late", "none"]), last_at: time, problems: z.array(z.string()),
  latest: recordSchema.extend({ rain_1h_mm: n, rain_24h_mm: n }).nullable(),
});
const stationsSchema = z.object({ configured: z.boolean(), simulated: z.boolean(), stations: z.array(stationSchema) });
const recordsSchema = z.object({ station: z.string(), records: z.array(recordSchema) });

export type Reading = z.infer<typeof recordSchema>;
export type Station = z.infer<typeof stationSchema>;
export type StationInput = Pick<Station, "display_name" | "volcano" | "site_id" | "station" | "lat" | "lon" | "elevation_m" | "channels" | "rain_total" | "active">;

const STATIONS = "/api/weather/v1/stations";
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

export const useStations = (volcano: string) =>
  useQuery({ queryKey: ["weather", "stations", volcano], queryFn: () => apiFetch(`${STATIONS}?${new URLSearchParams({ volcano }).toString()}`, stationsSchema), refetchInterval: 60_000 });

export const useRecords = (station: string, from: string, to: string) =>
  useQuery({
    queryKey: ["weather", "records", station, from, to],
    queryFn: () => apiFetch(`${STATIONS}/${encodeURIComponent(station)}/records?${new URLSearchParams({ from, to }).toString()}`, recordsSchema),
    refetchInterval: 60_000,
    placeholderData: (prev) => (prev?.station === station ? prev : undefined),
  });

function useStationChange<V, T>(fn: (v: V) => Promise<T>, changed: string[]) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => Promise.all(changed.map((key) => client.invalidateQueries({ queryKey: ["weather", key] }))) });
}

export const useSaveStation = () =>
  useStationChange(({ id, body }: { id?: string; body: StationInput }) =>
    apiFetch(id ? `${STATIONS}/${encodeURIComponent(id)}` : STATIONS, stationSchema, { method: id ? "PATCH" : "POST", body: JSON.stringify(body) }), ["stations", "records"]);

export const useDeleteStation = () => useStationChange((id: string) => apiFetch(`${STATIONS}/${encodeURIComponent(id)}`, z.unknown(), { method: "DELETE" }), ["stations"]);

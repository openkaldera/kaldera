import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiFetch, usePlatformPermissions } from "@openkaldera/sdk";

const windSchema = z.object({ speed_ms: z.number(), toward_deg: z.number() });

/** The weather service's forecast wind over a volcano at a time and height above sea level. */
export const fetchWind = (volcano: string, at: string, heightM: number) =>
  apiFetch(`/api/weather/v1/forecasts/${encodeURIComponent(volcano)}/wind?${new URLSearchParams({ at, height_m: String(heightM) }).toString()}`, windSchema);

const stationsSchema = z.object({ stations: z.array(z.object({ id: z.string(), display_name: z.string(), elevation_m: z.number().nullable(), channels: z.object({ wind_speed: z.string().optional(), wind_direction: z.string().optional() }) })) });

/** The volcano's weather stations that measure wind; empty when they cannot be read. */
export function useWindStations(volcano: string) {
  const allowed = usePlatformPermissions(["weather.stations.read"]).can("weather.stations.read");
  const q = useQuery({ queryKey: ["gas", "weather-stations", volcano], queryFn: () => apiFetch(`/api/weather/v1/stations?${new URLSearchParams({ volcano }).toString()}`, stationsSchema), enabled: allowed, staleTime: 60_000 });
  return (q.data?.stations ?? []).filter((s) => s.channels.wind_speed && s.channels.wind_direction);
}

/** The mean wind a weather station measured over a window. */
export const fetchMeasuredWind = (station: string, from: string, to: string) =>
  apiFetch(`/api/weather/v1/stations/${encodeURIComponent(station)}/wind?${new URLSearchParams({ from, to }).toString()}`, windSchema);

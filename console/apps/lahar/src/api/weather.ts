import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { apiFetch, usePlatformPermissions } from "@openkaldera/sdk";

const schema = z.object({
  stations: z.array(z.object({
    id: z.string(), display_name: z.string(), site_id: z.string().nullable(), station: z.string(), lat: z.number(), lon: z.number(), elevation_m: z.number().nullable(),
    channels: z.object({ rain: z.string().optional() }), rain_total: z.boolean(),
  })),
});

/** The weather stations that measure rain; empty when they cannot be read. */
export function useRainStations() {
  const allowed = usePlatformPermissions(["weather.stations.read"]).can("weather.stations.read");
  const q = useQuery({ queryKey: ["lahar", "weather-stations"], queryFn: () => apiFetch("/api/weather/v1/stations", schema), enabled: allowed, staleTime: 60_000 });
  return (q.data?.stations ?? []).filter((s) => s.channels.rain);
}

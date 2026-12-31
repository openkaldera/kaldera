import { lazy } from "react";
import { CloudRainWind } from "lucide-react";
import { defineApp } from "@openkaldera/app-sdk";
import { weatherMessages } from "./messages";

const WeatherPage = lazy(() => import("./WeatherPage").then((m) => ({ default: m.WeatherPage })));

/** The forecast wind by height, temperature and rain over a volcano, and what its weather stations measure. */
export const app = defineApp({
  id: "weather",
  messages: weatherMessages,
  category: "applications",
  layer: "applications",
  version: "0.1.0",
  permissions: ["weather.forecasts.read", "weather.stations.read", "weather.stations.update", "registry.network.read"],
  icon: CloudRainWind,
  keywords: ["weather", "wind", "rain", "forecast", "wind profile", "plume direction", "ash drift", "flight level", "weather station", "humidity", "pressure", "temperature", "stasiun cuaca", "kelembapan", "tekanan", "suhu", "angin", "cuaca", "hujan", "prakiraan", "arah abu"],
  contentWidth: "full",
  help: {
    summary: "helpSummary",
    topics: [
      { title: "helpWindTitle", body: "helpWindBody" },
      { title: "helpForecastTitle", body: "helpForecastBody" },
      { title: "helpMeasuredTitle", body: "helpMeasuredBody" },
      { title: "helpCompareTitle", body: "helpCompareBody" },
    ],
  },
  volcano: true,
  routes: [{ path: "", element: <WeatherPage /> }],
});

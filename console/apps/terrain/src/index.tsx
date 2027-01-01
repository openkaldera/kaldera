import { lazy } from "react";
import { MountainSnow } from "lucide-react";
import { defineApp } from "@openkaldera/app-sdk";
import { terrainMessages } from "./messages";

const TerrainPage = lazy(() => import("./TerrainPage").then((m) => ({ default: m.TerrainPage })));

/** Where pyroclastic flows and lahars would go, and how a dome grows between elevation surveys. */
export const app = defineApp({
  id: "terrain",
  messages: terrainMessages,
  category: "applications",
  layer: "applications",
  version: "0.1.0",
  permissions: ["lahar.status.read", "terrain.runs.read", "terrain.scenarios.approve", "terrain.scenarios.update", "terrain.settings.update", "terrain.surveys.delete", "terrain.surveys.update"],
  icon: MountainSnow,
  keywords: [
    "flow path", "pyroclastic", "block and ash", "surge", "lahar", "dome", "dome growth", "volume", "drone", "photogrammetry", "elevation", "dem", "geotiff", "terrain",
    "jalur aliran", "awan panas", "guguran", "kubah", "pertumbuhan kubah", "volume kubah", "peta elevasi", "ketinggian",
  ],
  contentWidth: "full",
  help: {
    summary: "helpSummary",
    topics: [
      { title: "helpReadTitle", body: "helpReadBody" },
      { title: "helpScenarioTitle", body: "helpScenarioBody" },
      { title: "helpDomeTitle", body: "helpDomeBody" },
      { title: "helpLimitsTitle", body: "helpLimitsBody" },
    ],
  },
  volcano: true,
  routes: [{ path: "", element: <TerrainPage /> }],
});

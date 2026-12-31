import { lazy } from "react";
import { CloudFog } from "lucide-react";
import { defineApp } from "@openkaldera/app-sdk";
import { ashfallMessages } from "./messages";

const AshfallPage = lazy(() => import("./AshfallPage").then((m) => ({ default: m.AshfallPage })));

/** The chance of ash on the ground around a volcano, for the coming days and for an eruption under way. */
export const app = defineApp({
  id: "ashfall",
  messages: ashfallMessages,
  category: "applications",
  layer: "applications",
  version: "0.1.0",
  permissions: ["ashfall.runs.read", "ashfall.runs.create", "ashfall.scenarios.update", "ashfall.scenarios.approve", "ashfall.settings.update"],
  icon: CloudFog,
  keywords: ["ash", "ash fall", "tephra", "forecast", "eruption", "villages", "scenario", "kg/m2", "abu", "hujan abu", "abu vulkanik", "prakiraan", "skenario", "desa"],
  contentWidth: "full",
  help: {
    summary: "helpSummary",
    topics: [
      { title: "helpReadTitle", body: "helpReadBody" },
      { title: "helpRunTitle", body: "helpRunBody" },
      { title: "helpScenarioTitle", body: "helpScenarioBody" },
      { title: "helpLimitsTitle", body: "helpLimitsBody" },
    ],
  },
  volcano: true,
  routes: [{ path: "", element: <AshfallPage /> }],
});

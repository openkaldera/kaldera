import { lazy } from "react";
import { LineChart } from "lucide-react";
import { defineApp } from "@openkaldera/app-sdk";
import { dataMessages } from "./messages";

const DataExplorer = lazy(() => import("./explorer/DataExplorer").then((m) => ({ default: m.DataExplorer })));
const ArchivePage = lazy(() => import("./archive/ArchivePage").then((m) => ({ default: m.ArchivePage })));

export const app = defineApp({
  id: "data",
  messages: dataMessages,
  category: "streams",
  layer: "streams",
  version: "1.1.0",
  permissions: [
    "dataapi.observations.read", "dataapi.observations.download", "device.stations.getStatus", "device.status.read",
    "fdsnws.streams.read", "fdsnws.streams.download",
  ],
  icon: LineChart,
  keywords: ["observations", "telemetry", "query", "plot", "gaps", "archive", "waveform", "miniseed", "download", "availability", "arsip", "gelombang", "unduh"],
  help: {
    summary: "appDescription",
    topics: [
      { title: "helpGapsTitle", body: "helpGapsBody", pages: [""] },
      { title: "helpBandTitle", body: "helpBandBody", pages: [""] },
      { title: "helpZoomTitle", body: "helpZoomBody", pages: [""] },
      { title: "helpCoverageTitle", body: "helpCoverageBody", pages: ["archive"] },
      { title: "helpDownloadTitle", body: "helpDownloadBody", pages: ["archive"] },
      { title: "helpWhoTitle", body: "helpWhoBody", pages: ["", "archive"] },
    ],
  },
  contentWidth: "full",
  routes: [
    { path: "", element: <DataExplorer />, layout: "workspace", density: "compact" },
    { path: "archive", element: <ArchivePage />, density: "compact" },
  ],
  navigation: [
    { text: "navExplorer", path: "", end: true },
    { text: "navArchive", path: "archive" },
  ],
});

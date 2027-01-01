import { lazy } from "react";
import { Siren } from "lucide-react";
import { defineApp } from "@openkaldera/app-sdk";
import { exercisesMessages } from "./messages";

const RunsPage = lazy(() => import("./runs/RunsPage").then((m) => ({ default: m.RunsPage })));
const RunPage = lazy(() => import("./runs/RunPage").then((m) => ({ default: m.RunPage })));
const ScenariosPage = lazy(() => import("./scenarios/ScenariosPage").then((m) => ({ default: m.ScenariosPage })));
const ScenarioPage = lazy(() => import("./scenarios/ScenarioPage").then((m) => ({ default: m.ScenarioPage })));
const MessageBell = lazy(() => import("./MessageBell").then((m) => ({ default: m.MessageBell })));

/** Rehearses an eruption on a copy of the platform, and shows how long each decision took. */
export const app = defineApp({
  id: "exercises",
  messages: exercisesMessages,
  category: "applications",
  layer: "applications",
  version: "0.1.0",
  exercise: true,
  permissions: ["exercises.runs.control", "exercises.runs.note", "exercises.runs.read", "exercises.scenarios.read", "exercises.scenarios.update"],
  icon: Siren,
  keywords: ["exercise", "rehearsal", "drill", "training", "scenario", "crisis", "debrief", "latihan", "gladi", "simulasi", "skenario", "krisis", "evaluasi"],
  background: MessageBell,
  help: {
    summary: "helpSummary",
    topics: [
      { title: "helpTeamTitle", body: "helpTeamBody" },
      { title: "helpControlTitle", body: "helpControlBody" },
      { title: "helpTimesTitle", body: "helpTimesBody", pages: ["runs/:id"] },
      { title: "helpLimitsTitle", body: "helpLimitsBody" },
    ],
  },
  routes: [
    { path: "", element: <RunsPage /> },
    { path: "runs/:id", element: <RunPage />, title: "exercise" },
    { path: "scenarios", element: <ScenariosPage />, title: "scenarios" },
    { path: "scenarios/:id", element: <ScenarioPage />, title: "scenario", contentWidth: "form" },
  ],
  navigation: [
    { text: "navRuns", path: "", end: true },
    { text: "scenarios", path: "scenarios" },
  ],
});

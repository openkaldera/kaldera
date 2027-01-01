import { useEffect } from "react";
import { useLocation } from "react-router";
import { useNotify } from "@openkaldera/app-sdk";
import { useRun, useStatus } from "./api";
import { useET } from "./messages";
import { useRights } from "./shared";

const TOLD = "kal.exercises.told";

function toldOf(run: string): number {
  try {
    const v = JSON.parse(localStorage.getItem(TOLD) ?? "null") as { run: string; count: number } | null;
    return v?.run === run ? v.count : 0;
  } catch {
    return 0;
  }
}

/** Shows an exercise's messages on whatever page the person is, and so in their inbox. */
export function MessageBell() {
  const t = useET();
  const notify = useNotify();
  const { read } = useRights();
  const id = useStatus(read).data?.running ?? "";
  const run = useRun(id, read).data;
  const here = useLocation().pathname === `/exercises/runs/${id}`;
  const messages = run?.status === "running" ? run.messages : undefined;
  useEffect(() => {
    if (!messages || messages.length === 0) return;
    const told = toldOf(id);
    if (messages.length <= told) return;
    try {
      localStorage.setItem(TOLD, JSON.stringify({ run: id, count: messages.length }));
    } catch {
      return;
    }
    // Someone who joins late reads the earlier ones on the exercise's page.
    if (!here) for (const m of messages.slice(told).slice(-3)) notify({ type: "warning", header: t("messageFrom", { from: m.from }), content: m.text });
  }, [messages, id, here, notify, t]);
  return null;
}

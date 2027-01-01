import type { ReactNode } from "react";
import { Lock } from "lucide-react";
import { formatDateTime, formatSeconds } from "@openkaldera/app-sdk";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { EmptyState, Loading, PageHeader } from "@openkaldera/ui";
import { useET } from "./messages";

const PERMISSIONS = ["exercises.runs.read", "exercises.runs.note", "exercises.runs.control", "exercises.scenarios.read", "exercises.scenarios.update"];

export type Rights = { read: boolean; note: boolean; control: boolean; scenarios: boolean; edit: boolean; pending: boolean };
export function useRights(): Rights {
  const p = usePlatformPermissions(PERMISSIONS);
  return {
    read: p.can("exercises.runs.read"), note: p.can("exercises.runs.note"), control: p.can("exercises.runs.control"),
    scenarios: p.can("exercises.scenarios.read"), edit: p.can("exercises.scenarios.update"), pending: p.pending,
  };
}

/** The page once the person's rights are known and allow it. */
export function Allowed({ ok, pending, title, why, children }: { ok: boolean; pending: boolean; title: string; why?: string; children: () => ReactNode }) {
  const t = useET();
  if (ok) return children();
  return (
    <>
      <PageHeader title={title} />
      {pending ? <Loading label={t("loading")} /> : <EmptyState icon={Lock} title={t("noAccessTitle")} description={why ?? t("noAccessBody")} headingLevel={2} />}
    </>
  );
}

export const who = (v: string) => v.replace(/^user:/, "");
export const clock = (at: string) => formatDateTime(at, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
export const span = (seconds: number) => formatSeconds(Math.max(0, Math.round(seconds)));
export const minutesText = (m: number) => formatSeconds(m * 60);

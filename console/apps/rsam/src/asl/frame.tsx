import type { ReactNode } from "react";
import { Link } from "react-router";
import { Lock } from "lucide-react";
import { formatDateTime, formatNumber } from "@openkaldera/app-sdk";
import { useChosenVolcano, VolcanoMissing } from "@openkaldera/registry";
import { usePlatformPermissions } from "@openkaldera/sdk";
import { EmptyState, ErrorState, FigureButton, Loading, PageHeader } from "@openkaldera/ui";
import { CALIBRATE, READ, SETTINGS_UPDATE, useVolcanoes, type Volcano } from "./api";
import { useAT } from "./messages";

export const useAslPermissions = () => usePlatformPermissions([READ, CALIBRATE, SETTINGS_UPDATE]);

/** The volcano in the address, else the first with ASL or DR on, else the first. */
export function useVolcano(): { volcano: Volcano | null; missing: string | null; pending: boolean; error: unknown } {
  const q = useVolcanoes();
  return { ...useChosenVolcano(q.data, (v) => v.active), pending: q.isPending, error: q.error };
}

/** Every source page: the permission gate, and the volcano's settings when it is off. */
export function AslPage({ title, description, actions, children }: { title: string; description: string; actions?: ReactNode; children: (v: Volcano) => ReactNode }) {
  const t = useAT();
  const perms = useAslPermissions();
  const { volcano, missing, pending, error } = useVolcano();
  const allowed = perms.can(READ);
  const body = !allowed ? (
    perms.pending ? <Loading label={t("loading")} /> : <EmptyState icon={Lock} title={t("noAccessTitle")} description={t("noAccessBody")} headingLevel={2} />
  ) : error ? (
    <ErrorState error={error} />
  ) : missing ? (
    <VolcanoMissing volcano={missing} app={t("sourcesTitle")} />
  ) : !volcano ? (
    pending ? <Loading label={t("loading")} /> : <EmptyState title={t("noVolcano")} description={t("noVolcanoBody")} headingLevel={2} />
  ) : !volcano.active ? (
    <EmptyState
      title={t("offTitle")}
      description={t("offBody", { volcano: volcano.display_name })}
      headingLevel={2}
      action={
        <Link to="/settings/volcanoes?section=tremor" className="text-link hover:underline">
          {t("openSettings")}
        </Link>
      }
    />
  ) : (
    children(volcano)
  );
  return (
    <>
      <PageHeader
        title={title}
        description={allowed ? description : undefined}
        actions={allowed ? actions : undefined}
      />
      {body}
    </>
  );
}

export function Panel({ id, title, note, actions, children }: { id: string; title: string; note?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl bg-surface p-[var(--d-pad)]">
      <div className="mb-[var(--d-gap-s)] flex flex-wrap items-start justify-between gap-x-[var(--d-gap)] gap-y-1">
        <div className="min-w-0 flex-[1_1_10rem]">
          <h2 id={id} className="type-heading text-fg">
            {title}
          </h2>
          {note && <p className="text-xs text-fg-muted">{note}</p>}
        </div>
        <div data-figure-actions className="flex flex-wrap items-center gap-[var(--d-gap-s)] empty:hidden">
          {actions}
          <FigureButton title={title} />
        </div>
      </div>
      {children}
    </section>
  );
}

export const num = (v: number | null | undefined, digits = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : formatNumber(Number(v.toFixed(digits)), { maximumFractionDigits: digits, minimumFractionDigits: digits }));
export const when = (iso: string | null | undefined) => (iso ? formatDateTime(iso, { dateStyle: "medium", timeStyle: "short" }) : "—");
export const clock = (sec: number) => formatDateTime(new Date(sec * 1000).toISOString(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

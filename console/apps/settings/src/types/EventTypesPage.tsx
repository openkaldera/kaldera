/** The event-type vocabulary: each type in display order with how many events use it. */
import { useState } from "react";
import { Plus } from "lucide-react";
import { useNotify, useT } from "@openkaldera/app-sdk";
import { apiErrorText, usePlatformPermissions } from "@openkaldera/sdk";
import { Button, Card, ErrorState, Loading, PageHeader } from "@openkaldera/ui";
import { useTypeMutations, useTypes, useTypeUsage, type EventType } from "../api/eventTypes";
import { settingsMessages } from "../messages";
import { ReadOnlyNote } from "../shared/ReadOnlyNote";
import { TypeDrawer } from "./TypeDrawer";
import { TypeHistory } from "./TypeHistory";
import { TypeRow } from "./TypeRow";

export function EventTypesPage() {
  const t = useT(settingsMessages);
  const notify = useNotify();
  const perms = usePlatformPermissions(["events.eventTypes.manage"]);
  const admin = perms.can("events.eventTypes.manage");
  const types = useTypes();
  const usage = useTypeUsage();
  const { reorder } = useTypeMutations();
  const [editing, setEditing] = useState<EventType | null | "new">(null);

  if (types.isPending) return <Loading label={t("loading")} />;
  if (types.isError) return <ErrorState error={types.error} onRetry={() => types.refetch()} />;
  const list = types.data;
  const counts = usage.data;
  const countOf = (code: string) => (counts ? (counts[code] ?? 0) : undefined);
  const max = Math.max(0, ...Object.values(counts ?? {}));
  const active = list.filter((x) => x.active).length;
  const states = { active, inactive: list.length - active };
  const move = (i: number, d: -1 | 1) => {
    const codes = list.map((x) => x.code);
    [codes[i], codes[i + d]] = [codes[i + d]!, codes[i]!];
    reorder.mutate(codes, { onError: (e) => notify({ type: "error", header: t("errorSave"), content: apiErrorText(e) }) });
  };
  const current = editing === "new" ? null : editing;

  return (
    <>
      <PageHeader
        title={t("typesTitle")}
        description={t("typesDescription")}
        meta={
          <span>
            {counts ? t("typesSummary", { ...states, events: Object.values(counts).reduce((a, b) => a + b, 0) }) : t("typesCount", states)}
            {usage.isLoadingError && <span className="text-bad"> · {t("usageFailed")}</span>}
          </span>
        }
        actions={
          admin && (
            <Button variant="primary" onClick={() => setEditing("new")}>
              <Plus aria-hidden className="size-4" />
              {t("addType")}
            </Button>
          )
        }
      />
      {!admin && !perms.pending && <ReadOnlyNote />}

      <div className="flex flex-col gap-[var(--d-gap-l)]">
        <Card className="overflow-hidden">
          <ol aria-label={t("typesTitle")} className="divide-y divide-line" aria-busy={reorder.isPending}>
            {list.map((x, i) => (
              <TypeRow
                key={x.code}
                type={x}
                count={countOf(x.code)}
                max={max}
                admin={admin}
                first={i === 0}
                last={i === list.length - 1}
                onMove={(d) => move(i, d)}
                onEdit={() => setEditing(x)}
              />
            ))}
          </ol>
        </Card>
        <TypeHistory />
      </div>

      <TypeDrawer open={editing !== null} type={current} usage={current ? countOf(current.code) : 0} onClose={() => setEditing(null)} />
    </>
  );
}

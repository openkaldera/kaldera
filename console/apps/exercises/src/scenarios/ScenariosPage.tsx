import { useState } from "react";
import { Link } from "react-router";
import { Plus, Trash2 } from "lucide-react";
import { formatDateTime, useLocale, useNotify } from "@openkaldera/app-sdk";
import { Alert, ConfirmDialog, ErrorState, IconButton, linkButtonClass, Loading, PageHeader, Panel } from "@openkaldera/ui";
import { useRemoveScenario, useScenarios, type Scenario } from "../api";
import { useET } from "../messages";
import { forLocale } from "../model";
import { factsText } from "../runs/RunsPage";
import { Allowed, useRights, who } from "../shared";

export const scenarioPath = (id: string) => `/exercises/scenarios/${encodeURIComponent(id)}`;

export function ScenariosPage() {
  const t = useET();
  const rights = useRights();
  return <Allowed ok={rights.scenarios} pending={rights.pending} title={t("scenarios")} why={t("noScenariosBody")}>{() => <Lists edit={rights.edit} />}</Allowed>;
}

function Lists({ edit }: { edit: boolean }) {
  const t = useET();
  const notify = useNotify();
  const q = useScenarios(true);
  const remove = useRemoveScenario();
  const [removing, setRemoving] = useState<Scenario | null>(null);
  const shown = forLocale(q.data?.scenarios ?? [], useLocale());
  const own = shown.filter((x) => !x.built_in);
  const item = (x: Scenario) => (
    <li key={x.id} className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-0.5 text-sm">
        <Link to={scenarioPath(x.id)} className="font-medium text-link hover:underline">{x.title}</Link>
        <span className="text-fg">{factsText(t, x)}</span>
        {x.description && <span className="type-measure whitespace-pre-line text-fg-muted">{x.description}</span>}
        {!x.built_in && <span className="text-xs text-fg-muted">{`${who(x.updated_by)}, ${formatDateTime(x.updated_at)}`}</span>}
      </div>
      {edit && (
        <div className="flex items-center gap-2">
          <Link to={`${scenarioPath("new")}?copy=${encodeURIComponent(x.id)}`} aria-label={`${t("copy")}: ${x.title}`} className={linkButtonClass()}>{t("copy")}</Link>
          {!x.built_in && <IconButton label={`${t("remove")}: ${x.title}`} icon={Trash2} onClick={() => { remove.reset(); setRemoving(x); }} />}
        </div>
      )}
    </li>
  );
  return (
    <>
      <PageHeader title={t("scenarios")} description={t("scenariosDescription")} actions={edit && <Link to={scenarioPath("new")} className={linkButtonClass("primary")}><Plus aria-hidden className="size-4" />{t("newScenario")}</Link>} />
      {q.error && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : !q.data ? <Loading label={t("loading")} /> : (
        <div className="flex flex-col gap-[var(--d-gap)]">
          <Alert type="info" announce={false}>{t("secret")}</Alert>
          <Panel title={t("ownScenarios")}>
            {own.length === 0 ? <p className="px-4 pb-4 text-sm text-fg-muted">{t("noOwn")}</p> : <ul className="flex flex-col gap-5 px-4 pb-4 pt-1">{own.map(item)}</ul>}
          </Panel>
          <Panel title={t("builtInScenarios")}><ul className="flex flex-col gap-5 px-4 pb-4 pt-1">{shown.filter((x) => x.built_in).map(item)}</ul></Panel>
        </div>
      )}
      {removing && (
        <ConfirmDialog
          open title={t("deleteScenario")} description={`${removing.title}. ${t("deleteScenarioBody")}`} confirmLabel={t("remove")} busy={remove.isPending} error={remove.error} onCancel={() => setRemoving(null)}
          onConfirm={() => remove.mutate(removing.id, { onSuccess: () => { notify({ type: "success", header: t("scenarioDeleted") }); setRemoving(null); } })}
        />
      )}
    </>
  );
}

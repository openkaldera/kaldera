import { useParams } from "react-router";
import { useT } from "@openkaldera/app-sdk";
import { EmptyState, ErrorState, Loading, PageHeader } from "@openkaldera/ui";
import { helpMessages } from "../messages";
import { Reader } from "../shared/Reader";
import { useLibrary } from "../shared/useLibrary";

export function RunbookPage() {
  const t = useT(helpMessages);
  const { id = "" } = useParams();
  const lib = useLibrary();
  if (lib.isPending) return <Loading label={t("loading")} />;
  if (lib.isError) return <ErrorState error={lib.error} onRetry={() => lib.refetch()} />;
  const rb = lib.data.runbooks.find((r) => r.id === id);
  if (!rb) return <EmptyState headingLevel={1} title={id} description={t("notFound")} />;
  return (
    <div className="max-w-4xl">
      <PageHeader title={rb.title} />
      <Reader source={rb.source} />
    </div>
  );
}

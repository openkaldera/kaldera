import { useT } from "@openkaldera/app-sdk";
import { ConfirmDialog } from "@openkaldera/ui";
import { useArchiveCatalogue, type Catalogue } from "../api";
import { pickerMessages } from "../messages";
import { catalogueName } from "./CatalogueSwitcher";

/** Archives a catalogue, or restores an archived one. */
export function ArchiveDialog({ c, open, onClose }: { c: Catalogue; open: boolean; onClose: () => void }) {
  const t = useT(pickerMessages);
  const archive = useArchiveCatalogue(c.id);
  const name = catalogueName(t, c);
  const back = !!c.archived_at;
  return (
    <ConfirmDialog
      open={open}
      tone={back ? "primary" : "destructive"}
      title={t(back ? "restoreTitle" : "archiveTitle", { name })}
      description={t(back ? "restoreBody" : "archiveBody")}
      confirmLabel={t(back ? "restoreCatalogue" : "archive")}
      busy={archive.isPending}
      error={archive.error}
      onCancel={() => {
        archive.reset();
        onClose();
      }}
      onConfirm={() => archive.mutate(!back, { onSuccess: onClose })}
    />
  );
}

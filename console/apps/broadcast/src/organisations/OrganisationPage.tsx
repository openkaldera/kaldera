import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { MoreHorizontal, Pencil, Trash2, UserPlus, Users } from "lucide-react";
import { useNotify } from "@openkaldera/app-sdk";
import { Button, buttonClass, ConfirmDialog, Container, EmptyState, ErrorState, Loading, Menu, PageHeader, Pager, usePaged } from "@openkaldera/ui";
import { useContacts, useDeleteOrganisation, useOrganisations } from "../api/hooks";
import { ContactForm } from "../contacts/ContactForm";
import { ReachIcons, ReachStrip } from "../contacts/consent";
import { displayAddress } from "../model/address";
import { usePerms } from "../shared/perms";
import { Avatar } from "../shared/ui";
import { useBT } from "../text";
import { OrgForm } from "./OrgForm";

export function OrganisationPage() {
  const t = useBT();
  const { id = "" } = useParams();
  const perms = usePerms();
  const orgs = useOrganisations();
  const contacts = useContacts();
  const del = useDeleteOrganisation();
  const notify = useNotify();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const members = (contacts.data ?? []).filter((c) => c.organisation_id === id).sort((a, b) => a.display_name.localeCompare(b.display_name));
  const { rows, pager } = usePaged(members, id);
  const failed = [orgs, contacts].find((x) => x.isError);
  if (failed)
    return (
      <>
        <PageHeader title={t("orgsTitle")} />
        <ErrorState error={failed.error} onRetry={() => failed.refetch()} />
      </>
    );
  if (!orgs.data || !contacts.data) return <Loading />;
  const o = orgs.data.find((x) => x.id === id);
  if (!o)
    return (
      <>
        <PageHeader title={t("orgNotFound")} />
        <EmptyState title={t("orgNotFound")} description={t("orgNotFoundBody")} headingLevel={2} />
      </>
    );
  const details = [
    [t("fOrgPhone"), o.phone ? displayAddress("sms", o.phone) : ""],
    [t("fOrgEmail"), o.email],
    [t("fWebsite"), o.website],
    [t("fNotes"), o.notes],
  ].filter(([, v]) => v);
  return (
    <>
      <PageHeader
        title={o.display_name}
        description={[t(`org_${o.type}`), o.region].filter(Boolean).join(" · ")}
        actions={
          <>
            {perms.can("broadcast.contacts.update") && (
              <>
                <Button onClick={() => setAdding(true)}>
                  <UserPlus aria-hidden className="size-4" />
                  {t("addPerson")}
                </Button>
                <Button onClick={() => setEditing(true)}>
                  <Pencil aria-hidden className="size-4" />
                  {t("edit")}
                </Button>
              </>
            )}
            {perms.can("broadcast.contacts.delete") && (
              <Menu label={t("moreActions")} className={buttonClass("ghost", "md", true)} items={[{ key: "delete", label: t("delete"), icon: Trash2, danger: true, onSelect: () => setDeleting(true) }]}>
                <MoreHorizontal aria-hidden className="size-4" />
              </Menu>
            )}
          </>
        }
      />
      <div className="grid items-start gap-[var(--d-gap)] xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Container title={t("peopleTitle")} flush>
          {members.length === 0 ? (
            <EmptyState icon={Users} title={t("noPeople")} description={t("noPeopleBody")} />
          ) : (
            <ul className="divide-y divide-line">
              {rows.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
                  <Avatar name={c.display_name} />
                  <div className="min-w-0 flex-1">
                    <Link to={`/broadcast/contacts/${c.id}`} className="font-medium text-link hover:underline">
                      {c.display_name}
                    </Link>
                    <div className="text-xs text-fg-muted">{c.role}</div>
                  </div>
                  <ReachIcons contact={c} />
                </li>
              ))}
            </ul>
          )}
          {members.length > 0 && <Pager {...pager} noun={t("contactsNoun")} />}
        </Container>
        <div className="flex min-w-0 flex-col gap-[var(--d-gap)]">
          <Container title={t("detailsTitle")}>
            {details.length === 0 && <p className="text-sm text-fg-muted">{t("noOrgDetails")}</p>}
            <dl className="grid gap-3 text-sm">
              {details.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2">
                  <dt className="text-xs font-medium text-fg-muted">{k}</dt>
                  <dd className="break-words text-fg">{v}</dd>
                </div>
              ))}
            </dl>
          </Container>
          {members.length > 0 && (
            <Container title={t("reachTitle")}>
              <ReachStrip contacts={members} />
            </Container>
          )}
        </div>
      </div>
      <OrgForm open={editing} org={o} onClose={() => setEditing(false)} />
      <ContactForm open={adding} contact={null} defaultOrganisation={o.id} onClose={() => setAdding(false)} />
      <ConfirmDialog
        open={deleting}
        title={t("deleteOrgTitle", { name: o.display_name })}
        description={t("deleteOrgBody", { count: members.length })}
        confirmLabel={t("delete")}
        busy={del.isPending}
        error={del.error}
        onCancel={() => setDeleting(false)}
        onConfirm={() =>
          del.mutate(o.id, {
            onSuccess: () => {
              notify({ type: "success", header: t("orgDeleted", { name: o.display_name }) });
              navigate("/broadcast/organisations");
            },
          })
        }
      />
    </>
  );
}
